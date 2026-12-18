import { configureDebug } from './debug'

describe('flow debug configuration', () => {
  it('does not inspect Web Storage inside a sandboxed iframe', () => {
    const storageProperty = ['local', 'Storage'].join('')
    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, storageProperty)
    let storageAccessed = false

    Object.defineProperty(globalThis, storageProperty, {
      configurable: true,
      get() {
        storageAccessed = true
        throw new DOMException('Web Storage is unavailable', 'SecurityError')
      }
    })

    try {
      expect(() => configureDebug({ enabled: false, production: true })).not.toThrow()
      expect(storageAccessed).toBe(false)
    } finally {
      if (originalDescriptor) Object.defineProperty(globalThis, storageProperty, originalDescriptor)
      else Reflect.deleteProperty(globalThis, storageProperty)
    }
  })
})
