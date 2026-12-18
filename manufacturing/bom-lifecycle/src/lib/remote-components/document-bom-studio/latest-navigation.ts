/** Serialize host navigation and skip superseded clicks while a command is pending. */
export function createLatestNavigation() {
  let sequence = 0
  let tail = Promise.resolve()
  let pending = false
  return {
    get pending() { return pending },
    run(operation: (isCurrent: () => boolean) => Promise<void>) {
      const request = ++sequence
      pending = true
      const isCurrent = () => request === sequence
      const result = tail.then(async () => {
        if (!isCurrent()) return
        try { await operation(isCurrent) }
        catch (reason) { if (isCurrent()) throw reason }
      }).finally(() => { if (isCurrent()) pending = false })
      // A failed command must not poison subsequent navigation.
      tail = result.catch(() => undefined)
      return result
    },
    cancel() { sequence++; pending = false }
  }
}
