import { superBomFeatureSchema } from './super-bom-characteristics'
import { superBomOwnerKindSchema, superBomApplicabilitySchema } from './super-bom-model'
import { getSuperBomFeatures } from './super-bom-model'
import { createHash } from 'node:crypto'
import { z } from 'zod/v3'
import type { JsonObject, JsonValue } from './types'
import { parseSuperBomModel, type SuperBomModel } from './super-bom-model'

const optionalNullable = <TSchema extends z.ZodTypeAny>(schema: TSchema) =>
  schema.nullish().transform((value) => value ?? undefined)

export const technicalNoticeJsonValueSchema: z.ZodType<JsonValue> = z.lazy(() => z.union([
  z.string().max(20_000),
  z.number().finite(),
  z.boolean(),
  z.null(),
  z.array(technicalNoticeJsonValueSchema).max(200),
  z.record(z.string().max(120), technicalNoticeJsonValueSchema)
]))

export const technicalNoticeEvidenceSchema = z.object({
  sourceDocumentId: z.string().uuid(),
  sourceType: z.enum(['technical_notice', 'technical_agreement', 'contract', 'drawing', 'bom', 'datasheet', 'human', 'other']),
  contentHash: optionalNullable(z.string().trim().min(1).max(200)),
  page: optionalNullable(z.number().int().positive().max(20_000)),
  sheet: optionalNullable(z.string().trim().min(1).max(200)),
  table: optionalNullable(z.string().trim().min(1).max(200)),
  chunkId: optionalNullable(z.string().trim().min(1).max(200)),
  sourceBlockIds: z.array(z.string().trim().min(1).max(200)).max(100).default([]),
  evidenceText: z.string().trim().min(1).max(8_000),
  locator: optionalNullable(z.record(z.string().max(120), technicalNoticeJsonValueSchema)),
  confidence: optionalNullable(z.number().min(0).max(1)),
  extractionMethod: z.enum(['text', 'table', 'visual', 'human']).default('text')
}).strict()

export const noticeIdentityFieldSchema = z.enum([
  'notice_number',
  'work_order',
  'design_number',
  'document_version',
  'issued_date',
  'target_product_hint',
  'target_bom_number',
  'target_bom_version'
])

export const bomChangeOperationTypeSchema = z.enum([
  'add_component',
  'remove_component',
  'replace_component',
  'update_quantity',
  'update_component_attribute',
  'update_root_attribute',
  'move_component'
])

export const nonBomClauseCategorySchema = z.enum([
  'manufacturing_process',
  'quality_inspection',
  'paint_surface',
  'packaging_delivery',
  'documentation',
  'installation_logistics',
  'other_non_bom'
])

export const dynamicFeatureContractSchema = z.object({
  revision: superBomFeatureSchema.shape.revision,
  definitionRef: superBomFeatureSchema.shape.definitionRef,
  definitionRevision: superBomFeatureSchema.shape.definitionRevision,
  categoryKey: superBomFeatureSchema.shape.categoryKey,
  requirementCategoryCode: superBomFeatureSchema.shape.requirementCategoryCode,
  purposes: superBomFeatureSchema.shape.purposes,
  valueDomain: superBomFeatureSchema.shape.valueDomain,
  valueConstraint: superBomFeatureSchema.shape.valueConstraint,
  selectionPolicy: superBomFeatureSchema.shape.selectionPolicy,
  optionValidation: superBomFeatureSchema.shape.optionValidation,
  evidenceIds: superBomFeatureSchema.shape.evidenceIds,

  featureKey: z.string().trim().min(1).max(160),
  name: z.string().trim().min(1).max(240),
  description: optionalNullable(z.string().trim().max(2_000)),
  ownerKind: superBomOwnerKindSchema,
  ownerRef: z.string().trim().min(1).max(160),
  valueType: z.enum(['string', 'number', 'boolean', 'enum', 'multi_enum']),
  unit: optionalNullable(z.string().trim().min(1).max(40)),
  options: z.array(technicalNoticeJsonValueSchema).max(500).default([]),
  aliases: z.array(z.string().trim().min(1).max(160)).max(100).default([]),
  required: z.boolean(),
  missingPolicy: z.enum(['block', 'warn', 'ignore']),
  matchPolicy: z.record(z.string().max(120), technicalNoticeJsonValueSchema),
  applicability: optionalNullable(superBomApplicabilitySchema),
  sourceBindings: z.array(z.object({
    sourceKind: z.enum(['drawing_characteristic', 'document_attribute', 'excel_attribute']),
    sourceCategoryCode: optionalNullable(z.string().trim().max(160)),
    sourceAttributeCode: z.string().trim().min(1).max(240),
    priority: z.number().int(),
    confirmationPolicy: z.enum(['manual', 'trusted_source'])
  }).strict()).max(100).default([])
}).strict().superRefine((feature, context) => {
  if (feature.ownerKind !== 'root' && !feature.ownerRef) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['ownerRef'], message: '非根产品 Feature 缺少 ownerRef' })
  }
})

const technicalNoticeInterpretationContractBaseSchema = z.object({
  superBomSnapshot: z.object({
    familyKey: z.string().trim().min(1).max(160),
    versionId: z.string().uuid(),
    version: z.string().trim().min(1).max(80),
    contentHash: z.string().trim().min(1).max(200)
  }).strict(),
  identityFields: z.array(noticeIdentityFieldSchema),
  featureContracts: z.array(dynamicFeatureContractSchema),
  operationTypes: z.array(bomChangeOperationTypeSchema),
  nonBomCategories: z.array(nonBomClauseCategorySchema),
  evidenceContract: z.literal('technical-notice-evidence')
})

export const technicalNoticeInterpretationContractSchema = technicalNoticeInterpretationContractBaseSchema.extend({
  contractKind: z.literal('technical-notice-interpretation'),
  referenceResolutionContract: z.literal('technical-notice-reference-resolution')
}).strict()

export const technicalNoticeIdentityPayloadSchema = z.object({
  field: noticeIdentityFieldSchema.describe(
    'Identity field semantics are strict: work_order is the manufacturing/job order; target_bom_number is the production BOM root item number used to find an exact PBOM; target_bom_version is only an explicitly stated PBOM version/revision. Never copy a work order into target_bom_number, never repeat target_bom_number as target_bom_version, and omit target_bom_version when the source does not state one.'
  ),
  rawValue: technicalNoticeJsonValueSchema.describe('The exact source value for this one identity field.'),
  normalizedValue: technicalNoticeJsonValueSchema.describe('The normalized value with the same business meaning as rawValue; do not infer a different identity type.'),
  confidence: z.number().min(0).max(1).optional()
}).strict()

export const technicalNoticeFeaturePayloadSchema = z.object({
  featureKey: z.string().trim().min(1).max(160),
  ownerType: z.enum(['root', 'component_role', 'structure_node']),
  ownerRef: z.string().trim().min(1).max(160).optional(),
  rawValue: technicalNoticeJsonValueSchema,
  normalizedValue: technicalNoticeJsonValueSchema,
  unit: z.string().trim().min(1).max(40).optional(),
  confidence: z.number().min(0).max(1).optional()
}).strict()

const componentReferenceShape = {
  materialNumber: z.string().trim().min(1).max(160).optional().describe('Exact material number stated by the notice, when present.'),
  componentRole: z.string().trim().min(1).max(160).optional().describe('Component role stated by the notice, such as terminal_box or fastener.'),
  nodeType: z.string().trim().min(1).max(160).optional().describe('Governed structure node type stated or unambiguously implied by the notice.'),
  parentMaterialNumber: z.string().trim().min(1).max(160).optional(),
  parentComponentRole: z.string().trim().min(1).max(160).optional(),
  ancestorMaterialNumbers: z.array(z.string().trim().min(1).max(160)).max(20).optional(),
  assemblyContext: z.array(z.string().trim().min(1).max(240)).max(20).optional(),
  applyToAllMatches: z.boolean().optional()
}

/** The union makes the minimum component selector visible in model-facing JSON Schema. */
export const componentReferenceIntentSchema = z.union([
  z.object({ ...componentReferenceShape, materialNumber: z.string().trim().min(1).max(160) }).strict(),
  z.object({ ...componentReferenceShape, componentRole: z.string().trim().min(1).max(160) }).strict(),
  z.object({ ...componentReferenceShape, nodeType: z.string().trim().min(1).max(160) }).strict()
])

const materialReferenceShape = {
  materialNumber: z.string().trim().min(1).max(160).optional().describe('Exact replacement material number stated by the notice, when present.'),
  materialName: z.string().trim().min(1).max(300).optional().describe('Replacement material name stated by the notice.'),
  materialClass: z.string().trim().min(1).max(160).optional(),
  componentRole: z.string().trim().min(1).max(160).optional(),
  aliases: z.array(z.string().trim().min(1).max(200)).max(20).optional()
}

/** The union makes the minimum replacement-material selector visible in model-facing JSON Schema. */
export const materialReferenceIntentSchema = z.union([
  z.object({ ...materialReferenceShape, materialNumber: z.string().trim().min(1).max(160) }).strict(),
  z.object({ ...materialReferenceShape, materialName: z.string().trim().min(1).max(300) }).strict(),
  z.object({ ...materialReferenceShape, aliases: z.array(z.string().trim().min(1).max(200)).min(1).max(20) }).strict()
])

const changeIntentCommonShape = {
  clauseId: z.string().trim().min(1).max(160).optional(),
  featureKey: z.string().trim().min(1).max(160).optional(),
  oldValue: technicalNoticeJsonValueSchema.optional(),
  newValue: technicalNoticeJsonValueSchema.optional(),
  rawText: z.string().trim().min(1).max(8_000),
  confidence: z.number().min(0).max(1).optional()
}

export interface TechnicalNoticeChangeIntent {
  clauseId?: string
  operationType: z.infer<typeof bomChangeOperationTypeSchema>
  sourceComponent?: z.infer<typeof componentReferenceIntentSchema>
  destinationParent?: z.infer<typeof componentReferenceIntentSchema>
  replacementMaterial?: z.infer<typeof materialReferenceIntentSchema>
  quantity?: number
  unit?: string
  featureKey?: string
  oldValue?: JsonValue
  newValue?: JsonValue
  rawText: string
  confidence?: number
}

/**
 * Each operation is a strict discriminated branch so the model sees its exact
 * required and forbidden fields before the first tool call.
 */
const addComponentChangeSchema = z.object({
    ...changeIntentCommonShape,
    operationType: z.literal('add_component'),
    destinationParent: componentReferenceIntentSchema,
    replacementMaterial: materialReferenceIntentSchema,
    quantity: z.number().positive().max(1_000_000_000).optional(),
    unit: z.string().trim().min(1).max(40).optional()
  }).strict()
const removeComponentChangeSchema = z.object({
    ...changeIntentCommonShape,
    operationType: z.literal('remove_component'),
    sourceComponent: componentReferenceIntentSchema
  }).strict()
const replaceComponentChangeSchema = z.object({
    ...changeIntentCommonShape,
    operationType: z.literal('replace_component'),
    sourceComponent: componentReferenceIntentSchema,
    replacementMaterial: materialReferenceIntentSchema
  }).strict()
const updateQuantityChangeSchema = z.object({
    ...changeIntentCommonShape,
    operationType: z.literal('update_quantity'),
    sourceComponent: componentReferenceIntentSchema,
    quantity: z.number().positive().max(1_000_000_000),
    unit: z.string().trim().min(1).max(40).optional()
  }).strict()
const updateComponentAttributeChangeSchema = z.object({
    ...changeIntentCommonShape,
    operationType: z.literal('update_component_attribute'),
    sourceComponent: componentReferenceIntentSchema,
    featureKey: z.string().trim().min(1).max(160),
    oldValue: technicalNoticeJsonValueSchema.optional(),
    newValue: technicalNoticeJsonValueSchema
  }).strict()
const updateRootAttributeChangeSchema = z.object({
    ...changeIntentCommonShape,
    operationType: z.literal('update_root_attribute'),
    featureKey: z.string().trim().min(1).max(160),
    oldValue: technicalNoticeJsonValueSchema.optional(),
    newValue: technicalNoticeJsonValueSchema
  }).strict()
const moveComponentChangeSchema = z.object({
    ...changeIntentCommonShape,
    operationType: z.literal('move_component'),
    sourceComponent: componentReferenceIntentSchema,
    destinationParent: componentReferenceIntentSchema
  }).strict()

export const technicalNoticeChangeIntentSchema: z.ZodType<TechnicalNoticeChangeIntent> = z.discriminatedUnion('operationType', [
  addComponentChangeSchema,
  removeComponentChangeSchema,
  replaceComponentChangeSchema,
  updateQuantityChangeSchema,
  updateComponentAttributeChangeSchema,
  updateRootAttributeChangeSchema,
  moveComponentChangeSchema
])

/** Model-facing input excludes server-owned clause identity. */
export const technicalNoticeChangeIntentInputSchema = z.discriminatedUnion('operationType', [
  addComponentChangeSchema.omit({ clauseId: true }),
  removeComponentChangeSchema.omit({ clauseId: true }),
  replaceComponentChangeSchema.omit({ clauseId: true }),
  updateQuantityChangeSchema.omit({ clauseId: true }),
  updateComponentAttributeChangeSchema.omit({ clauseId: true }),
  updateRootAttributeChangeSchema.omit({ clauseId: true }),
  moveComponentChangeSchema.omit({ clauseId: true })
])

export const technicalNoticeClausePayloadSchema = technicalNoticeChangeIntentSchema

export const technicalNoticeNonBomPayloadSchema = z.object({
  /** Optional on input. The server creates a stable clauseId when omitted. */
  clauseId: z.string().trim().min(1).max(160).optional(),
  rawText: z.string().trim().min(1).max(8_000),
  category: nonBomClauseCategorySchema,
  disposition: z.string().trim().min(1).max(2_000),
  confidence: z.number().min(0).max(1).optional()
}).strict()

/** Model-facing input excludes server-owned clause identity. */
export const technicalNoticeNonBomInputSchema = technicalNoticeNonBomPayloadSchema.omit({ clauseId: true })

export const technicalNoticeItemPayloadSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('identity'), value: technicalNoticeIdentityPayloadSchema }).strict(),
  z.object({ kind: z.literal('feature'), value: technicalNoticeFeaturePayloadSchema }).strict(),
  z.object({ kind: z.literal('clause'), value: technicalNoticeClausePayloadSchema }).strict(),
  z.object({ kind: z.literal('non_bom'), value: technicalNoticeNonBomPayloadSchema }).strict()
])

export type TechnicalNoticeInterpretationContract = z.infer<typeof technicalNoticeInterpretationContractSchema>
export type TechnicalNoticeItemPayload = z.infer<typeof technicalNoticeItemPayloadSchema>
export type TechnicalNoticeEvidence = z.infer<typeof technicalNoticeEvidenceSchema>
export type TechnicalNoticeClausePayload = z.infer<typeof technicalNoticeClausePayloadSchema>

export interface BuildTechnicalNoticeContractInput {
  familyKey: string
  versionId: string
  version: string
  contentHash: string
  model: unknown
}

/** Builds an immutable, product-family-specific interpretation contract without hardcoded engineering Features. */
export function buildTechnicalNoticeInterpretationContract(
  input: BuildTechnicalNoticeContractInput
): TechnicalNoticeInterpretationContract {
  const model = parseSuperBomModel(input.model)
  const sourceBindingsByFeature = bindingsByFeature(model)
  return technicalNoticeInterpretationContractSchema.parse({
    contractKind: 'technical-notice-interpretation',
    superBomSnapshot: {
      familyKey: input.familyKey,
      versionId: input.versionId,
      version: input.version,
      contentHash: input.contentHash
    },
    identityFields: noticeIdentityFieldSchema.options,
    featureContracts: getSuperBomFeatures(model).map((feature) => ({
      revision: feature.revision,
      definitionRef: feature.definitionRef,
      definitionRevision: feature.definitionRevision,
      categoryKey: feature.categoryKey,
      requirementCategoryCode: feature.requirementCategoryCode,
      purposes: feature.purposes,
      valueDomain: feature.valueDomain,
      valueConstraint: feature.valueConstraint,
      selectionPolicy: feature.selectionPolicy,
      optionValidation: feature.optionValidation,
      evidenceIds: feature.evidenceIds,
      featureKey: feature.key,
      name: feature.name,
      description: feature.description,
      ownerKind: feature.ownerKind,
      ownerRef: feature.ownerRef,
      valueType: feature.valueType,
      unit: feature.unit,
      options: feature.options.map(toJsonValue),
      aliases: feature.aliases,
      required: feature.required,
      missingPolicy: feature.matchPolicy.missingPolicy,
      matchPolicy: toJsonObject(feature.matchPolicy),
      applicability: feature.applicability ? toJsonObject(feature.applicability) : undefined,
      sourceBindings: sourceBindingsByFeature.get(feature.key) ?? []
    })),
    operationTypes: bomChangeOperationTypeSchema.options,
    nonBomCategories: nonBomClauseCategorySchema.options,
    evidenceContract: 'technical-notice-evidence',
    referenceResolutionContract: 'technical-notice-reference-resolution'
  })
}

export type ComponentReferenceIntent = z.infer<typeof componentReferenceIntentSchema>
export type MaterialReferenceIntent = z.infer<typeof materialReferenceIntentSchema>

export function parseTechnicalNoticeChangeIntent(clause: TechnicalNoticeClausePayload): TechnicalNoticeChangeIntent {
  return technicalNoticeChangeIntentSchema.parse(clause)
}

export function hashTechnicalNoticeValue(value: JsonValue): string {
  return createHash('sha256').update(JSON.stringify(canonicalJson(value))).digest('hex')
}

function bindingsByFeature(model: SuperBomModel) {
  const result = new Map<string, Array<{
    sourceKind: 'drawing_characteristic' | 'document_attribute' | 'excel_attribute'
    sourceCategoryCode?: string
    sourceAttributeCode: string
    priority: number
    confirmationPolicy: 'manual' | 'trusted_source'
  }>>()
  for (const binding of model.featureBindings.filter((item) => item.active)) {
    const items = result.get(binding.featureKey) ?? []
    items.push({
      sourceKind: binding.sourceKind,
      sourceCategoryCode: binding.sourceCategoryCode,
      sourceAttributeCode: binding.sourceAttributeCode,
      priority: binding.priority,
      confirmationPolicy: binding.confirmationPolicy
    })
    result.set(binding.featureKey, items.sort((left, right) => left.priority - right.priority))
  }
  return result
}

function toJsonObject(value: unknown): JsonObject {
  const parsed = JSON.parse(JSON.stringify(value)) as JsonValue
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error('Expected JSON object')
  return parsed
}

function toJsonValue(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue
}

function canonicalJson(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(canonicalJson)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalJson(value[key])]))
  }
  return value
}
