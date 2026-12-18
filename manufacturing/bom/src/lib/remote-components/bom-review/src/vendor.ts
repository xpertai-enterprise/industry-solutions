declare global {
  interface Window {
    React: any
    ReactDOM: any
  }
}

export const React: any = window.React
export const ReactDOM: any = window.ReactDOM
export const h: (...args: any[]) => any = React.createElement
