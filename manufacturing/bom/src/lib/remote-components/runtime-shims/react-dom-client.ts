import type { createRoot as CreateRoot } from 'react-dom/client'

interface ReactDomHostWindow extends Window {
  ReactDOM: { createRoot: typeof CreateRoot }
}

export const createRoot = (window as ReactDomHostWindow).ReactDOM.createRoot
