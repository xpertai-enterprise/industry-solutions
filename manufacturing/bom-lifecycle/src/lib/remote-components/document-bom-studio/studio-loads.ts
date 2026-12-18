/** Share only in-flight reads inside one mounted Studio; never cache another user's data. */
export function createStudioLoads() {
  let pending: { key: string; request: Promise<void> } | undefined
  let generation = 0
  const run = (key: string, work: () => Promise<void>): Promise<void> => {
    if (pending?.key === key) return pending.request
    generation++
    const request = work().finally(() => { if (pending?.request === request) pending = undefined })
    pending = { key, request }
    return request
  }
  return {
    has: (key: string) => pending?.key === key,
    run,
    async refresh(key: string, work: () => Promise<void>) {
      const previous = pending?.key === key ? pending.request : undefined
      if (!previous) return run(key, work)
      const observedGeneration = generation
      await previous
      if (observedGeneration === generation) return run(key, work)
    },
    cancel() {
      generation++
      pending = undefined
    }
  }
}
