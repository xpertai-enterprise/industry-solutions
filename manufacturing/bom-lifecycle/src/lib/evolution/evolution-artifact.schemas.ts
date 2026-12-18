import { z } from 'zod/v3'

const featureBindingRuleSchema = z.object({
  sourceKind: z.enum(['drawing_characteristic', 'document_attribute', 'excel_attribute']),
  sourceCategoryCode: z.string().trim().min(1).optional(),
  sourceAttributeCode: z.string().trim().min(1),
  featureKey: z.string().trim().min(1),
  productFamilyId: z.string().trim().min(1),
  superBomVersionId: z.string().trim().min(1),
  priority: z.number().int(),
  confirmationPolicy: z.enum(['manual', 'trusted_source']),
  conflictPolicy: z.enum(['highest_priority', 'require_review']),
  active: z.boolean()
}).strict()

export const featureBindingArtifactSchema = z.object({
  kind: z.literal('bom.feature_binding'),
  schemaVersion: z.literal('1.0.0'),
  bindings: z.array(featureBindingRuleSchema),
  generatedFrom: z.array(z.object({
    familyId: z.string(),
    versionId: z.string(),
    contentHash: z.string()
  }).strict())
}).strict()

const unitMappingSchema = z.object({
  sourceUnit: z.string().trim().min(1),
  targetUnit: z.string().trim().min(1),
  factor: z.number().finite().positive()
}).strict()

export const normalizationArtifactSchema = z.object({
  kind: z.literal('bom.normalization_policy'),
  schemaVersion: z.literal('1.0.0'),
  booleanTrueAliases: z.array(z.string()),
  booleanFalseAliases: z.array(z.string()),
  unitMappings: z.array(unitMappingSchema),
  valueAliases: z.array(z.object({ featureKey: z.string().trim().min(1), alias: z.string().trim().min(1), value: z.string().trim().min(1) }).strict()).optional(),
  enumMatch: z.enum(['normalized_exact']),
  unknownUnitPolicy: z.enum(['reject', 'review']),
  riskLevel: z.literal('high')
}).strict()

export const pbomMatchingArtifactSchema = z.object({
  kind: z.literal('bom.pbom_matching_policy'),
  schemaVersion: z.literal('1.0.0'),
  algorithmVersion: z.string().trim().min(1),
  recommendationThreshold: z.number().min(0).max(1),
  defaultFeatureWeight: z.number().positive(),
  requiredMismatchPolicy: z.literal('block'),
  missingRequiredPolicy: z.literal('block'),
  developmentOverrideAllowed: z.boolean()
}).strict()

export const ocrRoutingArtifactSchema = z.object({
  kind: z.literal('bom.ocr_routing_policy'),
  schemaVersion: z.literal('1.0.0'),
  mode: z.literal('observation_only'),
  capturedFields: z.array(z.enum([
    'routing_decision',
    'model_version',
    'document_fingerprint',
    'human_feedback'
  ]))
}).strict()

export const bomEvolutionArtifactSchema = z.discriminatedUnion('kind', [
  featureBindingArtifactSchema,
  normalizationArtifactSchema,
  pbomMatchingArtifactSchema,
  ocrRoutingArtifactSchema
])

export type FeatureBindingArtifact = z.infer<typeof featureBindingArtifactSchema>
export type NormalizationArtifact = z.infer<typeof normalizationArtifactSchema>
export type PbomMatchingArtifact = z.infer<typeof pbomMatchingArtifactSchema>
export type OcrRoutingArtifact = z.infer<typeof ocrRoutingArtifactSchema>
export type BomEvolutionArtifact = z.infer<typeof bomEvolutionArtifactSchema>
