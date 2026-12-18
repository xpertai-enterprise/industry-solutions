import type * as ReactDomNamespace from 'react-dom'

interface ReactDomHostWindow extends Window {
  ReactDOM: typeof ReactDomNamespace
}

const runtime = (window as ReactDomHostWindow).ReactDOM

export default runtime
export const createPortal = runtime.createPortal
export const flushSync = runtime.flushSync
export const unstable_batchedUpdates = runtime.unstable_batchedUpdates
