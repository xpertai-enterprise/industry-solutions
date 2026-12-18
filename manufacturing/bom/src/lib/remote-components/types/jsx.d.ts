import type { Attributes, Component, JSX as ReactJSX, ReactElement } from 'react'

declare global {
  namespace JSX {
    type Element = ReactElement

    interface ElementClass extends Component {}

    interface ElementAttributesProperty {
      props: object
    }

    interface ElementChildrenAttribute {
      children: object
    }

    interface IntrinsicAttributes extends Attributes {}

    interface IntrinsicElements extends ReactJSX.IntrinsicElements {}
  }
}

export {}
