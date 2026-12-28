import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  installReadableStreamAsyncIteratorPolyfill,
  type AsyncIterableStreamPrototype,
} from './readable-stream-async-iterator'

const DIST_REMOTE_ROOT = join(__dirname, '..', '..', '..', '..', 'dist', 'lib', 'remote-components')

function createWebKitStreamClass(chunks: readonly string[], failOnIndex?: number) {
  class FakeWebKitReadableStream {
    private index = 0
    private locked = false

    isLocked() {
      return this.locked
    }

    getReader() {
      if (this.locked) throw new TypeError('ReadableStream is locked')
      this.locked = true
      return {
        read: async () => {
          if (failOnIndex !== undefined && this.index === failOnIndex) {
            throw new Error('stream read boom')
          }
          if (this.index >= chunks.length) return { done: true, value: undefined }
          const value = chunks[this.index]
          this.index += 1
          return { done: false, value }
        },
        releaseLock: () => {
          this.locked = false
        },
      }
    }
  }
  return FakeWebKitReadableStream
}

describe('Shift-left WebKit ReadableStream async iterator compatibility', () => {
  it.each([
    'bom-contract-bom-studio',
    'bom-sales-order-bom-studio',
    'bom-lifecycle-document-center',
  ])('built %s/preview.js ships the Symbol.asyncIterator polyfill with reader releaseLock cleanup', (entryKey) => {
    const bundle = readFileSync(join(DIST_REMOTE_ROOT, entryKey, 'preview.js'), 'utf8')
    expect(bundle).toMatch(/Symbol\.asyncIterator,\{configurable:(!0|true),writable:(!0|true),enumerable:(!1|false)/)
    expect(bundle).toContain('ReadableStream')
    expect(bundle).toContain('releaseLock')
  })

  it('installs Symbol.asyncIterator on a WebKit-like ReadableStream prototype and releases the reader on finish, break, and error', async () => {
    const FakeStream = createWebKitStreamClass(['alpha', 'beta'])
    const unpatched = new FakeStream() as unknown as AsyncIterable<string>
    await expect(async () => {
      const collected: string[] = []
      for await (const chunk of unpatched) collected.push(chunk)
      return collected
    }).rejects.toThrow(TypeError)

    expect(
      installReadableStreamAsyncIteratorPolyfill(
        FakeStream as unknown as { prototype?: AsyncIterableStreamPrototype },
      ),
    ).toBe(true)
    // Idempotent when already present.
    expect(
      installReadableStreamAsyncIteratorPolyfill(
        FakeStream as unknown as { prototype?: AsyncIterableStreamPrototype },
      ),
    ).toBe(false)

    // Normal completion.
    const normal = new FakeStream()
    const values: string[] = []
    for await (const chunk of normal as unknown as AsyncIterable<string>) values.push(chunk)
    expect(values).toEqual(['alpha', 'beta'])
    expect(normal.isLocked()).toBe(false)

    // Early break.
    const early = new FakeStream()
    const firstOnly: string[] = []
    for await (const chunk of early as unknown as AsyncIterable<string>) {
      firstOnly.push(chunk)
      break
    }
    expect(firstOnly).toEqual(['alpha'])
    expect(early.isLocked()).toBe(false)

    // Thrown read error.
    const FailingStream = createWebKitStreamClass(['first', 'second'], 1)
    installReadableStreamAsyncIteratorPolyfill(
      FailingStream as unknown as { prototype?: AsyncIterableStreamPrototype },
    )
    const failing = new FailingStream()
    await expect(async () => {
      const read: string[] = []
      for await (const chunk of failing as unknown as AsyncIterable<string>) read.push(chunk)
    }).rejects.toThrow('stream read boom')
    expect(failing.isLocked()).toBe(false)
  })
})
