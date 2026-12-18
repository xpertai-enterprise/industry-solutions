import { z } from 'zod/v3'
import { DomainRuleViolation } from '../../domain/errors'
import { superBomFeatureSchema } from '../../domain/super-bom-characteristics'
import type { FeatureChangeCandidate, FeatureGapInput } from './contracts'

export const FEATURE_DISPLAY_NAME_DESCRIPTION = 'Human-readable attribute name in the language of the proposal label. For Chinese requirements use a Chinese business name. Keep the technical key and the requested value separate from this name.'

export const FEATURE_NAMING_RULES = `Separate feature.key, feature.name and the contract value. feature.key is the stable English snake_case identifier; feature.name is a concise human-readable attribute name in the language of the proposal label, grounded in the source evidence. Chinese requirements must have Chinese business names; English requirements keep English names. Preserve standard abbreviations such as IP and ABS. Never copy the technical key into feature.name, or use the requested value as the name. Do not copy an entire requirement including its value into the name. For example, a Chinese automotive requirement "汽车电机涂装颜色：蓝色" gives key="paint_color", name="汽车电机涂装颜色", while "蓝色" remains the contract value, not a global default. Aliases are evidence-backed alternative names for the same attribute, never invented translations or values; use [] when none are supplied.`

export const featureNameOutputSchema = z.object({
  name: superBomFeatureSchema.shape.name.describe(FEATURE_DISPLAY_NAME_DESCRIPTION)
}).strict()

function nameIssue(candidate: FeatureChangeCandidate, proposal: FeatureGapInput): string | undefined {
  if (candidate.kind !== 'new_feature') return
  if (candidate.feature.name === candidate.feature.key) return 'The display name repeats the technical key.'
  if (typeof proposal.value === 'string' && candidate.feature.name === proposal.value.trim()) return 'The display name repeats the contract value.'
  return undefined
}

export function assertGeneratedFeatureName(candidate: FeatureChangeCandidate, proposal: FeatureGapInput): void {
  const issue = nameIssue(candidate, proposal)
  if (issue) throw new DomainRuleViolation('feature_display_name_invalid', `${issue} Generate a human-readable attribute name from the source evidence.`, ['feature.name'])
}

type FeatureNameRepairInput = {
  featureKey: string
  currentName: string
  issue: string
  proposal: FeatureGapInput
}

/** Repair only display metadata, once, before a candidate is persisted or reviewed. */
export async function repairGeneratedFeatureName(
  candidate: FeatureChangeCandidate,
  proposal: FeatureGapInput,
  generateName: (input: FeatureNameRepairInput) => Promise<z.infer<typeof featureNameOutputSchema>>
): Promise<FeatureChangeCandidate> {
  const issue = nameIssue(candidate, proposal)
  if (candidate.kind !== 'new_feature' || !issue) return candidate
  const { name } = featureNameOutputSchema.parse(await generateName({
    featureKey: candidate.feature.key, currentName: candidate.feature.name, issue, proposal
  }))
  const repaired = { ...candidate, feature: { ...candidate.feature, name } }
  assertGeneratedFeatureName(repaired, proposal)
  return repaired
}
