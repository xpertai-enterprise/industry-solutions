import { DomainRuleViolation } from '../../domain/errors'
import type { DocumentFeatureObservation } from './contracts'
import { documentHash } from './document-bom.store'

/** Distinct values remain reviewable; repeated values merge their exact evidence instead of appending. */
export function mergeFeatureObservations(all: DocumentFeatureObservation[], incoming: DocumentFeatureObservation, surface: 'view' | 'agent') {
  const byValue = new Map<string, DocumentFeatureObservation>()
  const candidates = surface === 'view' ? [incoming] : [...all.filter(o => o.featureKey === incoming.featureKey), incoming]
  for (const item of candidates) {
    const key = observationValueKey(item)
    const previous = byValue.get(key)
    const evidence = new Map([...previous?.evidence ?? [], ...item.evidence].map(e => [documentHash(e), e]))
    byValue.set(key, { ...item, confidence: Math.min(previous?.confidence ?? item.confidence, item.confidence), evidence: [...evidence.values()] })
  }
  const first = all.findIndex(o => o.featureKey === incoming.featureKey)
  const others = all.filter(o => o.featureKey !== incoming.featureKey)
  const at = first < 0 ? others.length : first
  const observations = [...others.slice(0, at), ...byValue.values(), ...others.slice(at)]
  return { observations, conflict: byValue.size > 1, changed: documentHash(observations) !== documentHash(all) }
}
export function observationValueKey(item: Pick<DocumentFeatureObservation, 'value' | 'unit'>) { return documentHash({ value: item.value, unit: item.unit ?? '' }) }
export function distinctFeatureValues(all: DocumentFeatureObservation[], featureKey: string) {
  return all.filter(o => o.featureKey === featureKey).reduce<DocumentFeatureObservation[]>((result, item) => mergeFeatureObservations(result, item, 'agent').observations, [])
}

/** An atomic observation group cannot mix products' feature keys or manufacture a conflict from retries. */
export function validateConflictObservations(observations: DocumentFeatureObservation[]) {
  if (observations.length < 2 || observations.length > 10 || new Set(observations.map(o => o.featureKey)).size !== 1 || new Set(observations.map(observationValueKey)).size < 2) {
    throw new DomainRuleViolation('distinct_conflict_observations_required', 'Save at least two different source observations for the same existing feature, each with its own exact evidence. This records an unresolved conflict, not a final selected value.')
  }
}
