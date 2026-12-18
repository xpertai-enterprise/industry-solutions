/** Keep retries idempotent after the Case commits but Project provisioning times out. */
export function createCaseAttempt() {
  const attempts = new Map<string, string>()
  return {
    id(input: object) {
      // Creation inputs are flat. Sorting makes equivalent submissions share an id.
      const key = JSON.stringify(Object.entries(input).sort(([a], [b]) => a.localeCompare(b)))
      let id = attempts.get(key)
      if (!id) { id = crypto.randomUUID(); attempts.set(key, id) }
      return id
    },
    clear() { attempts.clear() }
  }
}
