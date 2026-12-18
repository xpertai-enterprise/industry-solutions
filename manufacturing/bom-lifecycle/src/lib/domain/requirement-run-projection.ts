import type { JsonObject, JsonValue } from './types'

export type RequirementFieldDiagnosticStatus =
  | 'mapped'
  | 'validation_failed'
  | 'unmapped'
  | 'searched_no_evidence'
  | 'not_searched'

export interface RequirementRunItem {
  requirementKey: string
  scopeId?: string
  status: 'candidate' | 'confirmed' | 'conflict' | 'rejected'
  extractionRunId?: string
}

export interface RequirementFieldDiagnosticInput {
  key: string
  name?: string
  aliases?: string[]
  category?: string
  applicability?: 'case' | 'repeatable_change' | 'any'
}

export interface RequirementObservationDiagnosticInput {
  status: 'collected' | 'mapped' | 'unmapped' | 'invalid'
  scopeId?: string
  mappedRequirementKey?: string
  suggestedRequirementKey?: string
  rawAttribute: string
  validationMessage?: string
}

export interface RequirementSourceSearchDiagnosticInput {
  searchedRequirementKeys: string[]
  gapSearchRequirementKeys: string[]
}

export interface RequirementFieldDiagnostic extends JsonObject {
  fieldKey: string
  scopeId: string
  status: RequirementFieldDiagnosticStatus
  searchedSourceCount: number
  validationMessage: JsonValue
  historicalNotReproduced: boolean
}

/**
 * Human decisions and manually supplied requirements survive extraction runs.
 * Unreviewed Agent output belongs only to the run that produced it.
 */
export function isCurrentRequirementForRun(item: RequirementRunItem, runId?: string) {
  return !item.extractionRunId
    || item.extractionRunId === runId
    || item.status === 'confirmed'
    || item.status === 'rejected'
}

export function currentRequirementsForRun<T extends RequirementRunItem>(items: readonly T[], runId?: string): T[] {
  return items.filter((item) => isCurrentRequirementForRun(item, runId))
}

export function historicalRequirementsForRun<T extends RequirementRunItem>(items: readonly T[], runId?: string): T[] {
  return items.filter((item) => !isCurrentRequirementForRun(item, runId))
}

export function buildRequirementFieldDiagnostics(input: {
  fields: readonly RequirementFieldDiagnosticInput[]
  contractVersion?: string
  scopeIds: readonly string[]
  observations: readonly RequirementObservationDiagnosticInput[]
  sourceStates: readonly RequirementSourceSearchDiagnosticInput[]
  requirements: readonly RequirementRunItem[]
  runId?: string
}): RequirementFieldDiagnostic[] {
  const searchedSourceCountByField = new Map<string, number>()
  for (const state of input.sourceStates) {
    for (const key of new Set(state.searchedRequirementKeys)) {
      searchedSourceCountByField.set(key, (searchedSourceCountByField.get(key) ?? 0) + 1)
    }
  }
  const historicalKeys = new Set(historicalRequirementsForRun(input.requirements, input.runId)
    .map((item) => `${scopeIdOf(item.scopeId)}|${item.requirementKey}`))

  return input.scopeIds.flatMap((scopeIdInput) => {
    const scopeId = scopeIdOf(scopeIdInput)
    const scopedObservations = input.observations.filter((item) => scopeIdOf(item.scopeId) === scopeId)
    return input.fields.filter((field) => fieldAppliesToScope(field, input.contractVersion, scopeId)).map((field) => {
      const aliases = new Set([field.key, field.name ?? '', ...(field.aliases ?? [])].map(normalizeIdentity).filter(Boolean))
      const matches = scopedObservations.filter((observation) => {
        const identities = [observation.mappedRequirementKey, observation.suggestedRequirementKey, observation.rawAttribute]
          .map((value) => normalizeIdentity(value ?? ''))
          .filter(Boolean)
        return identities.some((identity) => aliases.has(identity))
      })
      const invalid = matches.find((item) => item.status === 'invalid')
      const unmapped = matches.find((item) => item.status === 'unmapped')
      const mapped = matches.some((item) => item.status === 'mapped')
      const searchedSourceCount = searchedSourceCountByField.get(field.key) ?? 0
      const status: RequirementFieldDiagnosticStatus = mapped
        ? 'mapped'
        : invalid
          ? 'validation_failed'
          : unmapped
            ? 'unmapped'
            : searchedSourceCount
              ? 'searched_no_evidence'
              : 'not_searched'
      return {
        fieldKey: field.key,
        scopeId,
        status,
        searchedSourceCount,
        validationMessage: invalid?.validationMessage ?? unmapped?.validationMessage ?? null,
        historicalNotReproduced: historicalKeys.has(`${scopeId}|${field.key}`)
      }
    })
  })
}

function fieldAppliesToScope(
  field: RequirementFieldDiagnosticInput,
  contractVersion: string | undefined,
  scopeId: string
) {
  const applicability = field.applicability
    ?? (contractVersion === 'technical-notice-change-v1'
      ? field.category === 'pbom_identity'
        ? 'case'
        : field.category === 'notice_change' ? 'repeatable_change' : 'any'
      : 'any')
  if (applicability === 'any') return true
  return applicability === 'case' ? scopeId === 'case' : scopeId !== 'case'
}

function scopeIdOf(value?: string) {
  return value?.trim() || 'case'
}

function normalizeIdentity(value: string) {
  return value.trim().toLocaleLowerCase().replace(/[\s_\-./\\:：()（）]+/g, '')
}
