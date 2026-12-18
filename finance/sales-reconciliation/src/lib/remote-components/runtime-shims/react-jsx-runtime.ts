import type { JSX, JSXElementConstructor, Key, ReactElement } from 'react'
import ReactRuntime from './react'

type JsxElementType = keyof JSX.IntrinsicElements | JSXElementConstructor<Record<string, never>>

export const Fragment = ReactRuntime.Fragment

export function jsx(type: JsxElementType, props: Record<string, unknown>, key?: Key): ReactElement {
  return ReactRuntime.createElement(type, key == null ? props : { ...props, key })
}

export const jsxs = jsx
export const jsxDEV = jsx
