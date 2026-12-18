export interface SandboxMemoryStorage {
  getItem<T>(key: string): T | null
  setItem<T>(key: string, value: T): T
  removeItem(key: string): void
  clear(): void
  key(index: number): string | null
  keys(): string[]
  iterate<T, U>(
    iteratee: (value: T, key: string, iterationNumber: number) => U | undefined
  ): U | undefined
}

/**
 * Remote components run in a sandboxed srcdoc iframe with an opaque origin.
 * Browser origin storage is intentionally unavailable there, so short-lived UI
 * preferences must stay in the iframe process unless the host explicitly
 * provides a persistence protocol.
 */
export function createSandboxMemoryStorage(): SandboxMemoryStorage {
  const values = new Map<string, unknown>()

  return {
    getItem<T>(key: string): T | null {
      return values.has(key) ? values.get(key) as T : null
    },
    setItem<T>(key: string, value: T): T {
      values.set(key, value)
      return value
    },
    removeItem(key: string): void {
      values.delete(key)
    },
    clear(): void {
      values.clear()
    },
    key(index: number): string | null {
      return [...values.keys()][index] ?? null
    },
    keys(): string[] {
      return [...values.keys()]
    },
    iterate<T, U>(
      iteratee: (value: T, key: string, iterationNumber: number) => U | undefined
    ): U | undefined {
      let iterationNumber = 1
      for (const [key, value] of values) {
        const result = iteratee(value as T, key, iterationNumber)
        if (result !== undefined) return result
        iterationNumber += 1
      }
      return undefined
    }
  }
}
