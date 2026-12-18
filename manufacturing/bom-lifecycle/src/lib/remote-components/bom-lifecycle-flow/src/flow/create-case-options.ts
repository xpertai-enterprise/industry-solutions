export interface CreateCaseSelectionOption {
  value: string
  label: string
  description?: string
  caseType?: 'sales_inquiry' | 'bom'
}

export function resolveCustomSelectionCandidate(query: string, options: CreateCaseSelectionOption[], enabled: boolean) {
  if (!enabled) return ''
  const candidate = query.trim().slice(0, 80)
  if (!candidate) return ''
  const matchesExisting = options.some((option) => (
    option.value.localeCompare(candidate, undefined, { sensitivity: 'accent' }) === 0
    || option.label.localeCompare(candidate, undefined, { sensitivity: 'accent' }) === 0
  ))
  return matchesExisting ? '' : candidate
}
