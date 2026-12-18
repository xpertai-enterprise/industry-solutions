import { createLatestNavigation } from './latest-navigation'

function deferred() {
  let resolve!: () => void; let reject!: (reason: unknown) => void
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const turn = () => new Promise<void>((resolve) => setImmediate(resolve))

describe('Studio rapid tab navigation', () => {
  it('lets a click on the still-selected tab supersede an in-flight switch away', async () => {
    const navigation = createLatestNavigation(); const ack = deferred(); const applied: string[] = []
    const away = navigation.run(async (current) => { await ack.promise; if (current()) applied.push('products') })
    await turn(); expect(navigation.pending).toBe(true)
    const reselect = navigation.run(async () => { applied.push('features') })
    ack.resolve(); await Promise.all([away, reselect])
    expect(applied).toEqual(['features']); expect(navigation.pending).toBe(false)
  })
  it('serializes host requests, skips intermediate clicks and applies only the latest tab', async () => {
    const navigation = createLatestNavigation(); const firstAck = deferred(); const sent: string[] = []; const applied: string[] = []
    const first = navigation.run(async (current) => { sent.push('sources'); await firstAck.promise; if (current()) applied.push('sources') })
    await turn()
    const middle = navigation.run(async () => { sent.push('products'); applied.push('products') })
    const last = navigation.run(async (current) => { sent.push('features'); if (current()) applied.push('features') })
    expect(sent).toEqual(['sources'])
    firstAck.resolve(); await Promise.all([first, middle, last])
    expect(sent).toEqual(['sources', 'features']); expect(applied).toEqual(['features'])
  })

  it('ignores failure from a superseded tab and continues navigation', async () => {
    const navigation = createLatestNavigation(); const ack = deferred(); const applied = jest.fn()
    const first = navigation.run(async () => ack.promise); await turn()
    const next = navigation.run(async () => { applied() })
    ack.reject(new Error('Old host command failed'))
    await expect(first).resolves.toBeUndefined(); await next; expect(applied).toHaveBeenCalledTimes(1)
  })

  it('reports a current failure without poisoning the next click', async () => {
    const navigation = createLatestNavigation(); const applied = jest.fn()
    await expect(navigation.run(async () => { throw new Error('Host rejected navigation') })).rejects.toThrow('Host rejected navigation')
    await navigation.run(async () => { applied() }); expect(applied).toHaveBeenCalledTimes(1)
  })

  it('does not apply outstanding navigation or send queued commands after unmount', async () => {
    const navigation = createLatestNavigation(); const ack = deferred(); const applied = jest.fn(); const send = jest.fn()
    const first = navigation.run(async (current) => { await ack.promise; if (current()) applied() }); await turn()
    const next = navigation.run(async () => { send() }); navigation.cancel(); ack.resolve()
    await Promise.all([first, next]); expect(applied).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled()
  })
})
