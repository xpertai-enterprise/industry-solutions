import { startPdfRenderSession } from './pdf-render-session'

function deferred() {
  let resolve!: () => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const cancelled = (name: string) => Object.assign(new Error('Preview replaced'), { name })
const turn = () => new Promise<void>((resolve) => setImmediate(resolve))

describe('PDF preview render ownership', () => {
  it('does not start canvas or text rendering when replaced during text extraction', async () => {
    const content = deferred(); const render = jest.fn(); const ready = jest.fn(); const error = jest.fn()
    const session = startPdfRenderSession({ prepare: () => content.promise, render, onReady: ready, onError: error })
    session.cancel(); content.resolve(); await session.done
    expect(render).not.toHaveBeenCalled(); expect(ready).not.toHaveBeenCalled(); expect(error).not.toHaveBeenCalled()
  })

  it('observes both task cancellations immediately, without an unhandled rejection', async () => {
    const canvas = deferred(); const text = deferred(); const ready = jest.fn(); const error = jest.fn()
    const session = startPdfRenderSession({ prepare: async () => undefined,
      render: (_, track) => {
        track({ promise: canvas.promise, cancel: () => canvas.reject(cancelled('RenderingCancelledException')) })
        track({ promise: text.promise, cancel: () => text.reject(cancelled('AbortException')) })
      }, onReady: ready, onError: error })
    await turn(); session.cancel(); await turn(); await session.done
    expect(ready).not.toHaveBeenCalled(); expect(error).not.toHaveBeenCalled()
  })

  it('waits for both layers and leaves the next render independent of a cancelled render', async () => {
    const old = deferred(); const ready = jest.fn()
    const previous = startPdfRenderSession({ prepare: () => old.promise, render: jest.fn(), onReady: ready, onError: jest.fn() })
    previous.cancel()
    const canvas = deferred(); const text = deferred()
    const next = startPdfRenderSession({ prepare: async () => undefined,
      render: (_, track) => { track({ promise: canvas.promise, cancel: jest.fn() }); track({ promise: text.promise, cancel: jest.fn() }) },
      onReady: ready, onError: jest.fn() })
    canvas.resolve(); await turn(); expect(ready).not.toHaveBeenCalled()
    text.resolve(); await next.done; old.resolve(); await previous.done
    expect(ready).toHaveBeenCalledTimes(1)
  })

  it('reports a real rendering failure and does not mark the page ready', async () => {
    const canvas = deferred(); const ready = jest.fn(); const error = jest.fn(); const failure = new Error('Invalid image data')
    const session = startPdfRenderSession({ prepare: async () => undefined,
      render: (_, track) => { track({ promise: canvas.promise, cancel: jest.fn() }) }, onReady: ready, onError: error })
    await turn(); canvas.reject(failure); await session.done
    expect(error).toHaveBeenCalledWith(failure); expect(ready).not.toHaveBeenCalled()
  })

  it('cancels an observed canvas if starting the text layer throws', async () => {
    const canvas = deferred(); const error = jest.fn(); const failure = new Error('Text layer setup failed')
    const cancel = jest.fn(() => canvas.reject(cancelled('RenderingCancelledException')))
    const session = startPdfRenderSession({ prepare: async () => undefined,
      render: (_, track) => { track({ promise: canvas.promise, cancel }); throw failure }, onReady: jest.fn(), onError: error })
    await session.done; await turn()
    expect(cancel).toHaveBeenCalledTimes(1); expect(error).toHaveBeenCalledTimes(1); expect(error).toHaveBeenCalledWith(failure)
  })
})
