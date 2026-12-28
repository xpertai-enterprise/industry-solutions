import { createHash } from 'node:crypto'

/**
 * Produces the same order-independent SHA-256 digest used for Project Pipeline
 * evidence references. Object key order is normalized so a plugin and the
 * platform can verify the same detached projection or receipt.
 */
export function erpCanonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(erpCanonicalJson).join(',')}]`

  const record = value as Record<string, unknown>
  return `{${Object.keys(record)
    .sort()
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${erpCanonicalJson(record[key])}`)
    .join(',')}}`
}

export function erpDigest(value: unknown): string {
  return createHash('sha256').update(erpCanonicalJson(value)).digest('hex')
}
