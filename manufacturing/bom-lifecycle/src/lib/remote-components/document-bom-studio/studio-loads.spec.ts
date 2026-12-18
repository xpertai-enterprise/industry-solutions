import { createStudioLoads } from './studio-loads'

it('shares a pending Case load across repeated initialization and releases it afterwards', async () => {
  const loads = createStudioLoads()
  let finish!: () => void
  const work = jest.fn(() => new Promise<void>(resolve => { finish = resolve }))
  const first = loads.run('case-1', work)
  const second = loads.run('case-1', work)
  expect(second).toBe(first)
  expect(work).toHaveBeenCalledTimes(1)
  finish()
  await first
  await loads.run('case-1', async () => undefined)
  expect(loads.has('case-1')).toBe(false)
})

it('does not share data across Cases and permits retry after a failed request', async () => {
  const loads = createStudioLoads()
  const failure = loads.run('case-1', async () => { throw new Error('unavailable') })
  await loads.run('case-2', async () => undefined)
  await expect(failure).rejects.toThrow('unavailable')
  expect(loads.has('case-1')).toBe(false)
  await expect(loads.run('case-1', async () => undefined)).resolves.toBeUndefined()
})

it('starts a fresh load when returning to a Case whose earlier request was superseded', async () => {
  const loads = createStudioLoads()
  let finishFirst!: () => void
  const first = loads.run('case-1', () => new Promise<void>(resolve => { finishFirst = resolve }))
  const second = loads.run('case-2', async () => undefined)
  const returned = loads.run('case-1', async () => undefined)
  expect(returned).not.toBe(first)
  finishFirst()
  await Promise.all([first, second, returned])
})

it('coalesces invalidations received during initialization into one subsequent refresh', async () => {
  const loads = createStudioLoads()
  let finish!: () => void
  const initial = loads.run('case-1', () => new Promise<void>(resolve => { finish = resolve }))
  const work = jest.fn(async () => undefined)
  const first = loads.refresh('case-1', work)
  const second = loads.refresh('case-1', work)
  expect(work).not.toHaveBeenCalled()
  finish()
  await Promise.all([initial, first, second])
  expect(work).toHaveBeenCalledTimes(1)
})

it('does not refresh a Case after its Studio has unmounted', async () => {
  const loads = createStudioLoads()
  let finish!: () => void
  const initial = loads.run('case-1', () => new Promise<void>(resolve => { finish = resolve }))
  const work = jest.fn(async () => undefined)
  const refresh = loads.refresh('case-1', work)
  loads.cancel()
  finish()
  await Promise.all([initial, refresh])
  expect(work).not.toHaveBeenCalled()
})
