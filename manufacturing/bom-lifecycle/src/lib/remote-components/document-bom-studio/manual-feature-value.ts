import type { JsonValue } from '../../domain/types'

export function parseManualFeatureValue(valueType: string, raw: string): JsonValue | undefined {
  if (!raw.trim()) return undefined
  if (valueType === 'number') return Number.isFinite(Number(raw)) ? Number(raw) : undefined
  if (valueType === 'boolean') return raw === 'true' ? true : raw === 'false' ? false : undefined
  if (valueType === 'multi_enum') { const values = [...new Set(raw.split(/[,，\n]/).map(s => s.trim()).filter(Boolean))]; return values.length ? values : undefined }
  return raw.trim()
}
