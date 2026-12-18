import { z } from 'zod/v3'
import type { JsonObject } from '../../bom-lifecycle-flow/src/bridge'
const objectArray = (value: JsonObject[string]): JsonObject[] => Array.isArray(value) ? value.filter((item): item is JsonObject => !!item && typeof item === 'object' && !Array.isArray(item)) : []
import { superBomModelSchema } from '../../../domain/super-bom-model'

export function availableValuesText(definition: JsonObject): string {
  return objectArray(definition['options']).filter(option => option['active'] !== false)
    .map(option => String(option['value'] ?? option['code'] ?? option['label'] ?? '')).filter(Boolean).join(', ')
}

export function parseOptionLines(text: string, definition: JsonObject): JsonObject[] {
  const old = objectArray(definition['options'])
  return [...new Set(text.split(/\r?\n/).map(value => value.trim()).filter(Boolean))].map((text, position) => {
    const value = definition['valueType'] === 'number' ? Number(text)
      : definition['valueType'] === 'boolean' ? text === 'true' ? true : text === 'false' ? false : null : text
    if (value === null || typeof value === 'number' && !Number.isFinite(value)) throw new Error('invalid_options')
    const existing = old.find(option => String(option['value'] ?? option['code'] ?? option['label']) === text)
    return existing ? { ...existing, value } : { value, position, active: true }
  })
}

const valuesImportSchema = z.object({
  schemaVersion: z.literal(1),
  familyCode: z.string().optional(),
  version: z.string().optional(),
  features: z.array(z.object({ key: z.string().min(1), name: z.string().optional(), valueType: z.string().optional(),
    values: z.array(z.union([z.string(), z.number().finite(), z.boolean()])) }).strict())
}).strict()

export function featureValuesTemplate(model: JsonObject) {
  return { schemaVersion: 1, features: objectArray(model['featureDefinitions']).map(definition => ({
    key: definition['key'], name: definition['name'], valueType: definition['valueType'],
    values: objectArray(definition['options']).map(option => option['value'] ?? option['code'] ?? option['label'])
  })) }
}

export function importFeatureValues(text: string, model: JsonObject): JsonObject {
  const input = valuesImportSchema.parse(JSON.parse(text))
  const definitions = objectArray(model['featureDefinitions'])
  const keys = new Set(input.features.map(feature => feature.key))
  if (keys.size !== input.features.length) throw new Error('duplicate_features')
  if (input.features.some(feature => !definitions.some(d => d['key'] === feature.key))) throw new Error('unknown_features')
  const next = { ...model, featureDefinitions: definitions.map(definition => {
    const row = input.features.find(feature => feature.key === definition['key'])
    if (!row) return definition
    if (row.values.some(value => typeof value !== (definition['valueType'] === 'number' ? 'number' : definition['valueType'] === 'boolean' ? 'boolean' : 'string'))) throw new Error('invalid_options')
    // JSON arrays preserve commas and line breaks within individual values.
    const old = objectArray(definition['options'])
    const options = [...new Set(row.values)].map((value, position) => {
      const previous = old.find(option => option['value'] === value)
      return previous ? { ...previous } : { value, active: true, position }
    })
    return { ...definition, options }
  }) }
  return JSON.parse(JSON.stringify(superBomModelSchema.parse(next)))
}
