import type * as ReactDOMNamespace from 'react-dom'
import type { createRoot as CreateRoot } from 'react-dom/client'

declare global { interface Window { ReactDOM: typeof ReactDOMNamespace & { createRoot: typeof CreateRoot } } }
const runtime = window.ReactDOM

export default runtime
export const createPortal = runtime.createPortal
export const flushSync = runtime.flushSync
export const unstable_batchedUpdates = runtime.unstable_batchedUpdates
