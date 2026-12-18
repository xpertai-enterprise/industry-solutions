import type * as ReactNamespace from 'react'

interface ReactHostWindow extends Window {
  React: typeof ReactNamespace
}

const runtime = (window as ReactHostWindow).React

export default runtime
export const Children = runtime.Children
export const Component = runtime.Component
export const createElement = runtime.createElement
export const createContext = runtime.createContext
export const createRef = runtime.createRef
export const Fragment = runtime.Fragment
export const forwardRef = runtime.forwardRef
export const isValidElement = runtime.isValidElement
export const memo = runtime.memo
export const cloneElement = runtime.cloneElement
export const PureComponent = runtime.PureComponent
export const startTransition = runtime.startTransition
export const StrictMode = runtime.StrictMode
export const Suspense = runtime.Suspense
export const useCallback = runtime.useCallback
export const useContext = runtime.useContext
export const useDebugValue = runtime.useDebugValue
export const useDeferredValue = runtime.useDeferredValue
export const useEffect = runtime.useEffect
export const useId = runtime.useId
export const useImperativeHandle = runtime.useImperativeHandle
export const useInsertionEffect = runtime.useInsertionEffect
export const useLayoutEffect = runtime.useLayoutEffect
export const useMemo = runtime.useMemo
export const useReducer = runtime.useReducer
export const useRef = runtime.useRef
export const useState = runtime.useState
export const useSyncExternalStore = runtime.useSyncExternalStore
export const useTransition = runtime.useTransition
export const version = runtime.version
