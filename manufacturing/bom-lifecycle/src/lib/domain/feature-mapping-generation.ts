import { z } from 'zod/v3'
import { featureDerivationSchema, mappingScalarSchema, standardConversion, type BidirectionalMapping } from './feature-derivation'
import { getSuperBomFeatures, superBomModelSchema } from './super-bom-model'

export const mappingGenerationInputSchema = z.object({
  versionId: z.string().uuid(), expectedRevision: z.number().int().positive(), model: superBomModelSchema,
  id: z.string().min(1).max(160), sourceAssignmentRef: z.string().min(1), targetAssignmentRef: z.string().min(1),
  kind: z.enum(['value_mapping', 'numeric_mapping']), prompt: z.string().trim().min(3).max(4000),
  sourceUnit: z.string().trim().max(160), targetUnit: z.string().trim().max(160),
  decimals: z.number().int().min(0).max(6), reverseDecimals: z.number().int().min(0).max(6)
}).strict()
export type MappingGenerationInput = z.infer<typeof mappingGenerationInputSchema>
// Required, closed JSON transport also works with JSON-object model providers.
export const mappingGenerationOutputSchema = z.object({
  candidate: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('value_mapping'), name: z.string().min(1).max(240),
      mappings: z.array(z.object({ from: mappingScalarSchema, to: mappingScalarSchema }).strict()).min(1).max(100) }).strict(),
    z.object({ kind: z.literal('numeric_mapping'), name: z.string().min(1).max(240),
      factor: z.number().finite(), offset: z.number().finite() }).strict()
  ]).nullable(),
  clarification: z.string().max(2000).nullable()
}).strict()
export function validateMappingGenerationInput(input: MappingGenerationInput) {
  const features = getSuperBomFeatures(input.model)
  const selected = [input.sourceAssignmentRef, input.targetAssignmentRef].map(key => features.find(f => f.key === key))
  if (input.sourceAssignmentRef === input.targetAssignmentRef || selected.some(f => !f || f.ownerKind !== 'root')) throw new Error('请选择两个不同的整机特征')
  if (input.kind === 'numeric_mapping') {
    if (!input.sourceUnit || !input.targetUnit || [input.sourceUnit, input.targetUnit].some(u => /^(马力|horsepower)$/i.test(u))) throw new Error('请先明确两侧单位；马力请选择 PS（公制）或 hp（机械）')
    if (selected.some((f, i) => f?.unit && f.unit !== [input.sourceUnit, input.targetUnit][i])) throw new Error('所选单位与特征定义不一致')
  }
  return selected
}
export function buildGeneratedMapping(input: MappingGenerationInput, output: z.infer<typeof mappingGenerationOutputSchema>): BidirectionalMapping {
  validateMappingGenerationInput(input)
  const { candidate, clarification } = mappingGenerationOutputSchema.parse(output)
  if (!candidate || clarification) throw new Error(clarification || '请补充明确的对应关系或换算说明')
  if (candidate.kind !== input.kind) throw new Error('生成的规则类型与所选映射方式不一致')
  const rule = featureDerivationSchema.parse({ id: input.id, name: candidate.name, kind: candidate.kind,
    sourceAssignmentRef: input.sourceAssignmentRef, targetAssignmentRef: input.targetAssignmentRef,
    active: true, bidirectional: true, prompt: input.prompt, rationale: input.prompt.slice(0, 2000), evidenceIds: [],
    ...(candidate.kind === 'value_mapping' ? { mappings: candidate.mappings } : {
      sourceUnit: input.sourceUnit, targetUnit: input.targetUnit, factor: candidate.factor, offset: candidate.offset,
      ...standardConversion(input.sourceUnit, input.targetUnit), decimals: input.decimals, reverseDecimals: input.reverseDecimals
    }) })
  superBomModelSchema.parse({ ...input.model, featureDerivations: [...(input.model.featureDerivations ?? []).filter(r => r.id !== input.id), rule] })
  if (rule.kind !== 'value_mapping' && rule.kind !== 'numeric_mapping') throw new Error('双向规则类型无效')
  return rule
}
