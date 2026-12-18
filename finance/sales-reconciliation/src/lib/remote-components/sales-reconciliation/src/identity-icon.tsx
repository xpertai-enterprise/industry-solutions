import * as React from 'react'
import {
  SALES_RECONCILIATION_ICON_COLORS,
  SALES_RECONCILIATION_ICON_PATHS
} from '../../../reconciliation-icon'

export function SalesReconciliationIdentityIcon(
  props: Omit<React.SVGProps<SVGSVGElement>, 'viewBox'>
) {
  return (
    <svg
      {...props}
      aria-hidden="true"
      data-icon="sales-reconciliation"
      focusable="false"
      viewBox="0 0 256 256"
    >
      <rect
        x="24"
        y="24"
        width="208"
        height="208"
        rx="44"
        fill={SALES_RECONCILIATION_ICON_COLORS.tile}
      />
      <path
        d={SALES_RECONCILIATION_ICON_PATHS.paper}
        fill={SALES_RECONCILIATION_ICON_COLORS.paper}
        stroke={SALES_RECONCILIATION_ICON_COLORS.primary}
        strokeWidth="14"
        strokeLinejoin="round"
      />
      <path
        d={SALES_RECONCILIATION_ICON_PATHS.fold}
        stroke={SALES_RECONCILIATION_ICON_COLORS.primary}
        strokeWidth="14"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M82 106h58M82 137h42"
        stroke={SALES_RECONCILIATION_ICON_COLORS.secondary}
        strokeWidth="13"
        strokeLinecap="round"
      />
      <circle
        cx="158"
        cy="158"
        r="38"
        fill={SALES_RECONCILIATION_ICON_COLORS.primary}
      />
      <path
        d={SALES_RECONCILIATION_ICON_PATHS.check}
        stroke={SALES_RECONCILIATION_ICON_COLORS.paper}
        strokeWidth="12"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
