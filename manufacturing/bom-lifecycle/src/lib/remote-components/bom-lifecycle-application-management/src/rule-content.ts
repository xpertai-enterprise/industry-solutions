import { bomEvolutionArtifactSchema, type BomEvolutionArtifact } from '../../../evolution/evolution-artifact.schemas'
import type { BomRuleStatus } from '../../../evolution/bom-rule-admin.contracts'

export function parseRuleContent(content: string | null | undefined, targetId: BomRuleStatus['targetId']): BomEvolutionArtifact | undefined {
  if (!content) return undefined
  try {
    const parsed = bomEvolutionArtifactSchema.safeParse(JSON.parse(content))
    return parsed.success && parsed.data.kind === targetId ? parsed.data : undefined
  } catch { return undefined }
}
