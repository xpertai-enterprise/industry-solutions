/// <reference types="jest" />

import { createSandboxMemoryStorage } from './sandbox-memory-storage'

describe('sandbox memory storage', () => {
  it('keeps values without using browser origin storage', () => {
    const storage = createSandboxMemoryStorage()

    expect(storage.getItem('sidebar')).toBeNull()
    expect(storage.setItem('sidebar', 'collapsed')).toBe('collapsed')
    expect(storage.getItem('sidebar')).toBe('collapsed')
    expect(storage.keys()).toEqual(['sidebar'])
    expect(storage.key(0)).toBe('sidebar')

    storage.removeItem('sidebar')
    expect(storage.getItem('sidebar')).toBeNull()
  })

  it('iterates in insertion order and stops when the callback returns a value', () => {
    const storage = createSandboxMemoryStorage()
    storage.setItem('first', 1)
    storage.setItem('second', 2)

    const visited: string[] = []
    const result = storage.iterate<number, number>((value, key, iterationNumber) => {
      visited.push(`${iterationNumber}:${key}`)
      return value === 2 ? value : undefined
    })

    expect(visited).toEqual(['1:first', '2:second'])
    expect(result).toBe(2)
  })
})
