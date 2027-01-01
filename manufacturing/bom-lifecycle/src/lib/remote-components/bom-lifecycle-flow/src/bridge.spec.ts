jest.mock('@xpert-ai/shadcn-ui/theme', () => ({
  installShadcnThemeVars: jest.fn()
}))

type MessageListener = (event: { data: unknown }) => void

const listeners = new Set<MessageListener>()
const posted: Array<{ message: Record<string, unknown>; targetOrigin: string; transfer: unknown[] }> = []

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
const originalParent = Object.getOwnPropertyDescriptor(globalThis, 'parent')

const fakeParent = {
  postMessage: (message: Record<string, unknown>, targetOrigin: string, transfer: unknown[] = []) => {
    posted.push({ message, targetOrigin, transfer })
  }
}

const fakeWindow = {
  addEventListener: (type: string, listener: MessageListener) => {
    if (type === 'message') listeners.add(listener)
  },
  removeEventListener: (type: string, listener: MessageListener) => {
    if (type === 'message') listeners.delete(listener)
  },
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
  requestAnimationFrame: (callback: () => void) => callback()
}

const fakeDocument = {
  documentElement: {
    classList: { toggle: jest.fn() },
    dataset: {} as Record<string, string>,
    style: { setProperty: jest.fn() },
    scrollHeight: 800
  }
}

Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true, writable: true })
Object.defineProperty(globalThis, 'document', { value: fakeDocument, configurable: true, writable: true })
Object.defineProperty(globalThis, 'parent', { value: fakeParent, configurable: true, writable: true })

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { remoteBridge } = require('./bridge') as typeof import('./bridge')

function emitHostMessage(data: Record<string, unknown>) {
  listeners.forEach((listener) => listener({ data }))
}

function respondSuccess(requestId: unknown, payload: Record<string, unknown> = { items: [] }) {
  emitHostMessage({
    channel: 'xpertai.remote_component',
    protocolVersion: 1,
    type: 'data',
    instanceId: 'inst-1',
    requestId,
    ...payload
  })
}

describe('remoteBridge pageKey propagation', () => {
  beforeEach(() => {
    posted.length = 0
  })

  afterAll(() => {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
    else delete (globalThis as Record<string, unknown>)['window']
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument)
    else delete (globalThis as Record<string, unknown>)['document']
    if (originalParent) Object.defineProperty(globalThis, 'parent', originalParent)
    else delete (globalThis as Record<string, unknown>)['parent']
  })

  it('derives manifest pageKey on init and attaches it to data, action, and file action requests', async () => {
    emitHostMessage({
      channel: 'xpertai.remote_component',
      protocolVersion: 1,
      type: 'init',
      instanceId: 'inst-1',
      manifest: { key: 'bom_super_bom_provider__bom_super_bom' }
    })

    expect(remoteBridge.pageKey()).toBe('bom_super_bom')

    const dataPromise = remoteBridge.requestData({ page: 1, pageSize: 50, parameters: { table: 'cases' } })
    const dataMsg = posted.at(-1)!.message
    expect(dataMsg['type']).toBe('requestData')
    expect((dataMsg['query'] as Record<string, unknown>)['parameters']).toEqual({
      table: 'cases',
      pageKey: 'bom_super_bom'
    })
    respondSuccess(dataMsg['requestId'])
    await dataPromise

    const emptyDataPromise = remoteBridge.requestData({})
    const emptyDataMsg = posted.at(-1)!.message
    expect((emptyDataMsg['query'] as Record<string, unknown>)['parameters']).toEqual({
      pageKey: 'bom_super_bom'
    })
    respondSuccess(emptyDataMsg['requestId'])
    await emptyDataPromise

    const actionPromise = remoteBridge.executeAction('refresh', { id: '1' })
    const actionMsg = posted.at(-1)!.message
    expect(actionMsg['type']).toBe('executeAction')
    expect(actionMsg['parameters']).toEqual({ pageKey: 'bom_super_bom' })
    respondSuccess(actionMsg['requestId'], { success: true })
    await actionPromise

    const filePromise = remoteBridge.executeFileAction('upload_source', new File(['x'], 'a.txt'), { caseId: '1' })
    await new Promise((resolve) => setImmediate(resolve))
    const fileMsg = posted.at(-1)!.message
    expect(fileMsg['type']).toBe('executeFileAction')
    expect(fileMsg['parameters']).toEqual({ pageKey: 'bom_super_bom' })
    respondSuccess(fileMsg['requestId'], { success: true })
    await filePromise

    const overridePromise = remoteBridge.requestData({ parameters: { pageKey: 'custom_page' } })
    const overrideMsg = posted.at(-1)!.message
    expect((overrideMsg['query'] as Record<string, unknown>)['parameters']).toEqual({
      pageKey: 'custom_page'
    })
    respondSuccess(overrideMsg['requestId'])
    await overridePromise
  })

  it('clears pageKey and leaves parameters untouched when re-initialized without a manifest', async () => {
    emitHostMessage({
      channel: 'xpertai.remote_component',
      protocolVersion: 1,
      type: 'init',
      instanceId: 'inst-1',
      manifest: undefined
    })

    expect(remoteBridge.pageKey()).toBeNull()

    const dataPromise = remoteBridge.requestData({ parameters: { table: 'cases' } })
    const dataMsg = posted.at(-1)!.message
    expect((dataMsg['query'] as Record<string, unknown>)['parameters']).toEqual({ table: 'cases' })
    respondSuccess(dataMsg['requestId'])
    await dataPromise

    const actionPromise = remoteBridge.executeAction('refresh', { id: '1' })
    const actionMsg = posted.at(-1)!.message
    expect(actionMsg['parameters']).toEqual({})
    respondSuccess(actionMsg['requestId'], { success: true })
    await actionPromise
  })
})
