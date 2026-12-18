import { createSandboxMemoryStorage } from '../sandbox-memory-storage'

const storage = createSandboxMemoryStorage()

const localForageMemoryAdapter = {
  async getItem<T>(key: string): Promise<T | null> {
    return storage.getItem<T>(key)
  },
  async setItem<T>(key: string, value: T): Promise<T> {
    return storage.setItem(key, value)
  },
  async removeItem(key: string): Promise<void> {
    storage.removeItem(key)
  },
  async clear(): Promise<void> {
    storage.clear()
  },
  async key(index: number): Promise<string | null> {
    return storage.key(index)
  },
  async keys(): Promise<string[]> {
    return storage.keys()
  },
  async iterate<T, U>(
    iteratee: (value: T, key: string, iterationNumber: number) => U | undefined
  ): Promise<U> {
    return storage.iterate(iteratee) as U
  }
}

export default localForageMemoryAdapter
