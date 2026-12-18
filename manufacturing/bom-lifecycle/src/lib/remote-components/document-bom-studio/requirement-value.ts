/** The business form accepts plain text; never interpret quoted text as executable JSON. */
export function requirementValue(type: string, input: string): string | number | boolean | null {
  const value = input.trim()
  if (!value) return null
  if (type === 'number') return Number.isFinite(Number(value)) ? Number(value) : null
  if (type === 'boolean') return value === 'true' ? true : value === 'false' ? false : null
  return value
}
