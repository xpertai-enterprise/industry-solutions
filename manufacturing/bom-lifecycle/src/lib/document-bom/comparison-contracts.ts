import { referenceMappingSchema } from '../domain/pbom-reference-mapping'
import { z } from 'zod/v3'
import { componentGraphDiagnosticsSchema } from '../domain/component-selection-evidence'
import { objectMatchSummarySchema } from '../domain/pbom-object-comparison'

export const comparisonQuerySchema = z.object({
  caseId: z.string().uuid(), productLineId: z.string().uuid(), mode: z.enum(['reference', 'component']),
  searchId: z.string().uuid().optional()
}).strict()
export type ComparisonQuery = z.infer<typeof comparisonQuerySchema>
export const comparisonCellSchema = z.object({
  value: z.string().nullable(), unit: z.string(), status: z.enum(['matched', 'different', 'blocked', 'unknown', 'unassessed']),
  reason: z.string().optional(), evidence: z.string().optional(), referenceMappings: z.array(referenceMappingSchema).optional()
}).strict()
export const comparisonColumnSchema = z.object({
  key: z.string(), name: z.string(), group: z.string(), required: z.boolean(), target: z.string().nullable(), unit: z.string(), source: z.string(),
  priority: z.enum(['core', 'standard']).optional()
}).strict()
export const comparisonRowSchema = z.object({
  id: z.string(), code: z.string(), name: z.string(), version: z.string(),
  admission: z.enum(['passed', 'blocked', 'unresolved']), featureScore: z.number().nullable(), structureScore: z.number().nullable(),
  cells: z.record(comparisonCellSchema), hasStructure: z.boolean(), referenceSummary: objectMatchSummarySchema.optional()
}).strict()
export const comparisonMatrixSchema = z.object({
  version: z.literal('candidate-comparison-v1'), mode: comparisonQuerySchema.shape.mode,
  targetName: z.string(), context: z.string(), columns: z.array(comparisonColumnSchema), rows: z.array(comparisonRowSchema),
  baseline: comparisonRowSchema.optional(), total: z.number(), page: z.number(), pageSize: z.number(),
  scanned: z.number().nullable(), complete: z.boolean(), stale: z.boolean(), warnings: z.array(z.string()),
  ordering: z.enum(['reference', 'selection']), orderingVersion: z.string().optional()
}).strict()
export const comparisonNodeSchema = z.object({
  key: z.string(), parentKey: z.string().nullable(), name: z.string(), materialNo: z.string(), quantity: z.number().nullable(), unit: z.string(),
  role: z.string(), materialClass: z.string(), position: z.string(),
  features: z.array(z.object({ name: z.string(), value: z.string(), unit: z.string() }).strict())
}).strict()
export const comparisonPairSchema = z.object({
  key: z.string(), target: z.string().nullable(), candidate: z.string().nullable(),
  status: z.enum(['aligned', 'missing', 'extra', 'ambiguous']), differences: z.array(z.string())
}).strict()
export const comparisonStructureSchema = z.object({
  version: z.literal('candidate-structure-v1'), title: z.string(), targetTitle: z.string(), candidateTitle: z.string(),
  targetNodes: z.array(comparisonNodeSchema), candidateNodes: z.array(comparisonNodeSchema), pairs: z.array(comparisonPairSchema),
  targetTotal: z.number(), candidateTotal: z.number(), complete: z.boolean(), stale: z.boolean(), warnings: z.array(z.string()),
  featureScore: z.number().nullable(), structureScore: z.number().nullable(),
  graph: componentGraphDiagnosticsSchema.optional()
}).strict()
export type ComparisonColumn = z.infer<typeof comparisonColumnSchema>
export type ComparisonCell = z.infer<typeof comparisonCellSchema>
export type ComparisonRow = z.infer<typeof comparisonRowSchema>
export type ComparisonMatrix = z.infer<typeof comparisonMatrixSchema>
export type ComparisonNode = z.infer<typeof comparisonNodeSchema>
export type ComparisonPair = z.infer<typeof comparisonPairSchema>
export type ComparisonStructure = z.infer<typeof comparisonStructureSchema>
