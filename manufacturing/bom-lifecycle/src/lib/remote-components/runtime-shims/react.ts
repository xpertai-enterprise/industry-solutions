import type * as ReactNamespace from 'react'

declare global { interface Window { React: typeof ReactNamespace } }
const runtime = window.React

export default runtime
export const Children = runtime.Children
export const Component = runtime.Component
export const Fragment = runtime.Fragment
export const PureComponent = runtime.PureComponent
export const StrictMode = runtime.StrictMode
export const Suspense = runtime.Suspense
export const cloneElement = runtime.cloneElement
export const createContext = runtime.createContext
export const createElement = runtime.createElement
export const createFactory = runtime.createFactory
export const createRef = runtime.createRef
export const forwardRef = runtime.forwardRef
export const isValidElement = runtime.isValidElement
export const lazy = runtime.lazy
export const memo = runtime.memo
export const startTransition = runtime.startTransition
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
