import { z } from 'zod/v3'
import { discoveredFeatureGapSchema as featureGapSchema } from '../evolution/contracts'
import { documentChangeIntentSchema, documentFeatureObservationSchema, documentJsonSchema } from './contracts'
import { evidenceRefInputSchema, resolveEvidenceRefs } from './evidence-refs'
import type { ProductEvidenceSource } from './product-evidence'
import type { ProductRow } from './product-row-contracts'

const evidence = z.array(evidenceRefInputSchema).min(1).max(20)
export const agentFeatureObservationSchema = documentFeatureObservationSchema.extend({ evidence }).strict()
export const agentRequirementGapSchema = featureGapSchema.extend({ evidence, explanation: featureGapSchema.shape.explanation.optional().describe('Only when needed to explain an engineering impact; source text is resolved by the server.') }).strict()
export const extractionAgentShapes = {
  put_feature: { observation: agentFeatureObservationSchema },
  put_feature_conflict: { observations: z.array(agentFeatureObservationSchema).min(2).max(10) },
  put_features: { results: z.array(documentJsonSchema).min(1).max(10).describe('Each item: {status:"identified",observation:{featureKey,value,unit?,confidence,evidence:[{refId,scopeRefId?,applicability?}]}} or {status:"not_found",featureKey,reason}. Do not copy source text/revisions/pages. Items validate independently.') },
  put_requirement_gap: { gap: agentRequirementGapSchema },
  put_change_intent: { intent: documentChangeIntentSchema.extend({ evidence }).strict() },
  finish_extraction: { uncoveredRequirements: z.array(agentRequirementGapSchema).max(200).default([]).describe('Only newly discovered requirements; omit when already saved by put_requirement_gap. Never repeat saved gaps.') }
} as const
export function isCompactExtractionAction(key: string): key is keyof typeof extractionAgentShapes { return Object.prototype.hasOwnProperty.call(extractionAgentShapes, key) }

/** Adapter only at the Agent boundary. View/domain contracts and their evidence validation stay intact. */
export function expandExtractionInput(key: keyof typeof extractionAgentShapes, input: Record<string, unknown>, sources: ProductEvidenceSource[], rows?: ProductRow[]): Record<string, unknown> {
  const expand = (value: unknown, gap = false) => {
    const record = z.object({ evidence: z.array(evidenceRefInputSchema) }).passthrough().parse(value)
    return { ...record, evidence: resolveEvidenceRefs(record.evidence, sources, rows), ...(gap ? { explanation: record['explanation'] ?? `原文中识别到未映射要求：${String(record['label'])}。详见来源证据。` } : {}) }
  }
  switch (key) {
    case 'put_feature': return { ...input, observation: expand(input['observation']) }
    case 'put_feature_conflict': return { ...input, observations: z.array(z.unknown()).parse(input['observations']).map(value => expand(value)) }
    case 'put_requirement_gap': return { ...input, gap: expand(input['gap'], true) }
    case 'put_change_intent': return { ...input, intent: expand(input['intent']) }
    case 'finish_extraction': return { ...input, uncoveredRequirements: z.array(z.unknown()).parse(input['uncoveredRequirements'] ?? []).map(value => expand(value, true)) }
    case 'put_features': return { ...input, results: z.array(z.unknown()).parse(input['results']).map(value => {
      const item = z.object({ status: z.string(), observation: z.unknown().optional() }).passthrough().safeParse(value)
      if (!item.success || item.data.status !== 'identified') return value
      try { return { ...item.data, observation: expand(item.data.observation) } }
      catch (error) { return { ...item.data, evidenceResolutionError: error instanceof Error ? error.message : 'Invalid evidence reference' } }
    }) }
  }
}
