import { z } from 'zod/v3'
import type { LifecycleCaseProductEntity, DocumentBomArtifactEntity } from './document-bom.entities'
import { sourceCoverageScopeHash } from './source-coverage'

import { fieldSearchReportSchema } from './field-search-contracts'
import { hasFeatureValue } from './feature-batch'
const groupScope = z.object({ scopeHash: z.string(), features: z.array(z.object({ key: z.string() })) })
const candidate = z.object({ groupId: z.string(), results: z.array(z.object({ featureKey: z.string(), status: z.enum(['identified', 'no_result', 'failed']), reason: z.string().optional() })) })

/** Only current, product-scoped search receipts establish absence; no observation alone does not. */
export function fieldSearchReports(product: Pick<LifecycleCaseProductEntity, 'id' | 'artifacts' | 'input'>, artifacts: Pick<DocumentBomArtifactEntity, 'id' | 'productLineId' | 'kind' | 'payload' | 'revision' | 'createdAt'>[]) {
  const own = artifacts.filter(a => a.productLineId === product.id)
  const resetTime = Math.max(0, ...own.filter(a => a.kind === 'feature_reset').map(a => a.createdAt?.getTime() ?? 0))
  const hash = sourceCoverageScopeHash(product)
  const seen = new Set<string>()
  const reports: z.infer<typeof fieldSearchReportSchema>[] = []
  for (const a of own.filter(a => a.kind === 'evidence_candidates').sort((a, b) => b.revision - a.revision)) {
    if ((a.createdAt?.getTime() ?? 0) <= resetTime) continue
    const parsed = candidate.safeParse(a.payload)
    if (!parsed.success) continue
    const group = groupScope.safeParse(own.find(g => g.id === parsed.data.groupId && g.kind === 'evidence_group')?.payload)
    if (!group.success || group.data.scopeHash !== hash) continue
    for (const result of parsed.data.results) {
      if (seen.has(result.featureKey) || !group.data.features.some(f => f.key === result.featureKey)) continue
      seen.add(result.featureKey)
      if (result.status === 'no_result') reports.push({ featureKey: result.featureKey, status: 'not_found', reason: result.reason ?? '' })
    }
  }
  return reports
}

/** A field is searched once it has a value, an explicit not-found observation, a manual decision, or a current no_result receipt. */
export function featureKeysAwaitingSearch(keys: readonly string[], product: Pick<LifecycleCaseProductEntity, 'observations'>, absentKeys: ReadonlySet<string>, manualKeys: ReadonlySet<string>) {
  return [...new Set(keys)].filter(key => !manualKeys.has(key) && !absentKeys.has(key) && !product.observations.some(o => o.featureKey === key && (hasFeatureValue(o) || o.extraction?.status === 'not_found')))
}

export function unsearchedFeatureKeys(keys: readonly string[], product: Pick<LifecycleCaseProductEntity, 'id' | 'artifacts' | 'input' | 'observations'>, artifacts: DocumentBomArtifactEntity[], manualKeys: ReadonlySet<string>) {
  return featureKeysAwaitingSearch(keys, product, new Set(fieldSearchReports(product, artifacts).map(r => r.featureKey)), manualKeys)
}
