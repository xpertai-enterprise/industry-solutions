export interface AsyncIterableStreamPrototype {
  getReader?: () => { read: () => Promise<{ done: boolean; value?: unknown }>; releaseLock: () => void }
  [Symbol.asyncIterator]?: () => AsyncIterableIterator<unknown>
}

export function installReadableStreamAsyncIteratorPolyfill(
  StreamCtor: { prototype?: AsyncIterableStreamPrototype } | undefined =
    typeof ReadableStream === 'function' ? (ReadableStream as unknown as { prototype?: AsyncIterableStreamPrototype }) : undefined,
): boolean {
  const proto = StreamCtor?.prototype
  if (!proto || typeof proto[Symbol.asyncIterator] === 'function') return false
  Object.defineProperty(proto, Symbol.asyncIterator, {
    configurable: true,
    writable: true,
    enumerable: false,
    value: function readableStreamAsyncIterator(this: { getReader: () => { read: () => Promise<{ done: boolean; value?: unknown }>; releaseLock: () => void } }) {
      const reader = this.getReader()
      let released = false
      const release = () => {
        if (!released) {
          released = true
          reader.releaseLock()
        }
      }
      return {
        async next() {
          try {
            const result = await reader.read()
            if (result.done) release()
            return { done: Boolean(result.done), value: result.value }
          } catch (error) {
            release()
            throw error
          }
        },
        async return(value?: unknown) {
          release()
          return { done: true as const, value }
        },
        [Symbol.asyncIterator]() {
          return this
        },
      }
    },
  })
  return true
}
