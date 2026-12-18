import type { createRoot as CreateRoot } from 'react-dom/client'
import type * as ReactDOMNamespace from 'react-dom'

declare global { interface Window { ReactDOM: typeof ReactDOMNamespace & { createRoot: typeof CreateRoot } } }
export const createRoot = window.ReactDOM.createRoot
