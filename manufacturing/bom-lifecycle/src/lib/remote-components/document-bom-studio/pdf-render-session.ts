interface RenderTask {
  promise: Promise<unknown>
  cancel: () => void
}

/** Each render owns its tasks; observe rejection before any further async work. */
export function startPdfRenderSession<T>(options: {
  prepare: () => Promise<T>
  render: (prepared: T, track: (task: RenderTask) => void) => void
  onReady: () => void
  onError: (reason: unknown) => void
}) {
  let active = true
  const tasks: RenderTask[] = []
  const results: Promise<boolean>[] = []
  const report = (reason: unknown) => {
    const name = reason && typeof reason === 'object' && 'name' in reason ? reason.name : ''
    if (active && name !== 'RenderingCancelledException' && name !== 'AbortException') options.onError(reason)
  }
  const cancelTasks = () => { for (const task of tasks) task.cancel() }
  const done = (async () => {
    const prepared = await options.prepare()
    if (!active) return
    options.render(prepared, (task) => {
      tasks.push(task)
      results.push(task.promise.then(() => true, (reason) => { report(reason); return false }))
    })
    const succeeded = await Promise.all(results)
    if (active && succeeded.every(Boolean)) options.onReady()
  })().catch((reason) => { report(reason); cancelTasks() })
  return { done, cancel: () => { active = false; cancelTasks() } }
}
