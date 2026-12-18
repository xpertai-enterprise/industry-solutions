import { documentRequirementFeatures } from './requirement-features'
import type { SuperBomModel } from '../../domain/super-bom-model'
import { text, type StudioFeatureGroup } from '../contracts'
import type { DocumentFeatureObservation } from './contracts'
import { featureValidation } from './engineering'

/** Read-only projection. Grouping cannot change field ownership, validation, or frozen model contents. */
export function projectStudioFeatureGroups(model: SuperBomModel | undefined, observations: DocumentFeatureObservation[], confirmationIssues: string[] = []): StudioFeatureGroup[] {
  const categories = new Map(model?.requirementCategories.map((category) => [category.code, category]))
  const { blockers: issues, warnings } = model ? featureValidation(model, observations) : { blockers: [], warnings: [] }
  const groups = new Map<string | null, StudioFeatureGroup>()
  const definitions = (model ? documentRequirementFeatures(model) : [])
  for (const feature of definitions) {
    const category = categories.get(feature.requirementCategoryCode)
    const code = category?.code ?? null
    let group = groups.get(code)
    if (!group) {
      group = { code, name: category ? text(category.name, category.name) : null, position: category?.position ?? Number.MAX_SAFE_INTEGER, fields: [] }
      groups.set(code, group)
    }
    group.fields.push({
      key: feature.key, name: text(feature.name, feature.name), description: feature.description ?? '',
      unit: feature.unit ?? '', required: feature.required || feature.matchPolicy.requiredForMatch,
      position: feature.position, issues: [...new Set([...issues, ...confirmationIssues].filter((issue) => issue.split(':')[1] === feature.key).map((issue) => issue.split(':')[0]))],
      warnings: warnings.filter(issue => issue.split(':')[1] === feature.key).map(issue => issue.split(':')[0])
    })
  }
  // Unknown observations remain visible for correction, but are never assigned a guessed category.
  for (const observation of observations) {
    if (definitions.some((feature) => feature.key === observation.featureKey)) continue
    const group = groups.get(null) ?? { code: null, name: null, position: Number.MAX_SAFE_INTEGER, fields: [] }
    if (!group.fields.some((field) => field.key === observation.featureKey)) group.fields.push({
      key: observation.featureKey, name: text(observation.featureKey, observation.featureKey), description: '',
      unit: observation.unit ?? '', required: false, position: Number.MAX_SAFE_INTEGER, issues: ['feature_not_in_contract']
    })
    groups.set(null, group)
  }
  for (const group of groups.values()) group.fields.sort((a, b) => a.position - b.position || a.key.localeCompare(b.key))
  return [...groups.values()].sort((a, b) => a.position - b.position || (a.code ?? '').localeCompare(b.code ?? ''))
}
