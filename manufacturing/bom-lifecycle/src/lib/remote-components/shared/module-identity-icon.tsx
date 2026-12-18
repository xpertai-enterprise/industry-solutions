import * as React from 'react'
import { moduleIconArtwork, type ModuleIcon } from '../../ui/module-icons'

/** Decorative when paired with the visible module title. */
export function ModuleIdentityIcon({ icon, className = 'size-8 shrink-0' }: { icon: ModuleIcon; className?: string }) {
  const art = moduleIconArtwork(icon)
  return <svg viewBox="0 0 256 256" aria-hidden="true" focusable="false" className={className}>
    <rect x="24" y="24" width="208" height="208" rx="40" fill={art.background} />
    <g transform="translate(56 56) scale(6)" fill="none" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d={art.primary} stroke={art.foreground} /><path d={art.detail} stroke={art.accent} />
    </g>
  </svg>
}
