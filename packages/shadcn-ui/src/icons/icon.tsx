import { forwardRef } from 'react'
import { HugeiconsIcon, type HugeiconsIconProps } from '@hugeicons/react'

export type { IconSvgElement, HugeiconsIconProps as IconProps } from '@hugeicons/react'

/** Decorative by default. Label meaningful icons or their interactive parent. */
export const Icon = forwardRef<SVGSVGElement, HugeiconsIconProps>((props, ref) => {
  const named = props['aria-label'] || props['aria-labelledby']
  return <HugeiconsIcon ref={ref} data-slot="icon" aria-hidden={named ? undefined : true} {...props} />
})
Icon.displayName = 'Icon'
