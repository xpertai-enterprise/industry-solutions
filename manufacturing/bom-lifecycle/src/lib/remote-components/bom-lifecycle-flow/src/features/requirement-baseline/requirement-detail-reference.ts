import type { JsonObject } from '../../bridge'

export function requirementDetailParameters(row?: JsonObject): JsonObject | undefined {
  if (!row) return undefined
  const scopeId = stringValue(row['scopeId'])
  const fieldKey = stringValue(row['fieldKey'])
  if (scopeId && fieldKey) return { scopeId, fieldKey }
  const requirementId = stringValue(row['requirementId'])
  return requirementId ? { requirementId } : undefined
}

export function selectedRequirementRow(rows: JsonObject[], selectedId: string): JsonObject | undefined {
  return (selectedId ? rows.find((row) => stringValue(row['id']) === selectedId) : undefined)
    ?? rows.find((row) => row['isBlocking'] === true)
    ?? rows.find((row) => stringValue(row['status']) === 'missing')
    ?? rows[0]
}

function stringValue(value: JsonObject[string]): string {
  return typeof value === 'string' ? value : ''
}
