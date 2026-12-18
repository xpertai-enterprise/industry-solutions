import type { DocumentFeatureObservation } from './contracts'
import type { JsonValue } from '../../domain/types'
import type { SuperBomModel } from '../../domain/super-bom-model'
import { getSuperBomFeatures } from '../../domain/super-bom-model'

/** Explicit product-to-component semantics. Never infer these from similar field names. */
export const componentRequirementBindings = {
  bearing_brand: { key: 'component_brand', operator: 'one_of' },
  stator_temperature_sensor: { key: 'sensor_type', operator: 'equals' },
  bearing_temperature_sensor: { key: 'sensor_type', operator: 'equals' }
} as const

export function componentRequirementBinding(key: string): { key: string; operator: 'one_of' | 'equals' } {
  return Object.entries(componentRequirementBindings).find(([source]) => source === key)?.[1] ?? { key, operator: 'equals' }
}

export function isKnownComponentUnit(unit: string | undefined): boolean {
  return Boolean(unit?.trim() && !['UNKNOWN', 'N/A', 'NULL'].includes(unit.trim().toUpperCase()))
}

/** Provenance, factory and order metadata are not engineering compatibility constraints. */
export function componentAttributes(attributes: Record<string, JsonValue>, model?: SuperBomModel) {
  const declared = new Set(model ? getSuperBomFeatures(model).filter(f => f.ownerKind !== 'root').map(f => f.key) : [])
  return Object.fromEntries(Object.entries(attributes).filter(([key]) => declared.has(key) || /^(component_|sensor_|bearing_temperature_(min|max)_c$)/.test(key)))
}

export function componentRequirementTasks(observations: DocumentFeatureObservation[]) {
  const groups = [
    ['bearing_brand'],
    ['stator_temperature_sensor', 'stator_temperature_count'],
    ['bearing_temperature_sensor', 'bearing_temperature_count']
  ]
  return groups.flatMap(keys => {
    const values = observations.filter(o => keys.includes(o.featureKey) && o.value !== null)
    if (!values.length) return []
    return [{ featureKeys: values.map(o => o.featureKey), requirements: Object.fromEntries(values.map(o => [o.featureKey, o.value])),
      quantityFeatureKey: values.find(o => o.featureKey.endsWith('_count'))?.featureKey,
      nextAction: 'Inspect the reference component and source. Record reuse if satisfied; otherwise save a component draft. A local empty search still permits an uncoded draft with explicit unresolved specifications and installation.' }]
  })
}
