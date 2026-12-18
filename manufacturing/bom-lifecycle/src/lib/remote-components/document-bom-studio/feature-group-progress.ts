import type { StudioFeatureGroup, StudioProduct } from '../../document-bom/contracts'

export const presentFeature = (feature: StudioProduct['features'][number]) => feature.status !== 'missing' && feature.value.trim() !== '' && feature.value !== 'null'

export function featureGroupProgress(group: StudioFeatureGroup, product: StudioProduct) {
  let covered = 0; let pending = 0; let blocking = 0
  for (const field of group.fields) {
    const observations = product.features.filter((feature) => feature.key === field.key && presentFeature(feature))
    if (observations.length) covered++
    const blocked = field.issues.length > 0 || (field.required && observations.length === 0)
    if (blocked) blocking++
    if (blocked || observations.some((feature) => feature.status === 'review')) pending++
  }
  return { covered, pending, blocking, total: group.fields.length }
}

