export const SALES_RECONCILIATION_ICON_ALT = 'Sales reconciliation'

export const SALES_RECONCILIATION_ICON_COLORS = {
  tile: '#DFF3EF',
  paper: '#FFFFFF',
  primary: '#0F766E',
  secondary: '#5AA89F'
} as const

export const SALES_RECONCILIATION_ICON_PATHS = {
  paper:
    'M74 58h88l28 28v94c0 12.15-9.85 22-22 22H74c-12.15 0-22-9.85-22-22V80c0-12.15 9.85-22 22-22Z',
  fold: 'M162 58v30h28',
  check: 'm139 159 13 13 26-29'
} as const

export const SALES_RECONCILIATION_ICON = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none" focusable="false">',
  `<rect x="24" y="24" width="208" height="208" rx="44" fill="${SALES_RECONCILIATION_ICON_COLORS.tile}"/>`,
  `<path d="${SALES_RECONCILIATION_ICON_PATHS.paper}" fill="${SALES_RECONCILIATION_ICON_COLORS.paper}" stroke="${SALES_RECONCILIATION_ICON_COLORS.primary}" stroke-width="14" stroke-linejoin="round"/>`,
  `<path d="${SALES_RECONCILIATION_ICON_PATHS.fold}" stroke="${SALES_RECONCILIATION_ICON_COLORS.primary}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>`,
  `<path d="M82 106h58M82 137h42" stroke="${SALES_RECONCILIATION_ICON_COLORS.secondary}" stroke-width="13" stroke-linecap="round"/>`,
  `<circle cx="158" cy="158" r="38" fill="${SALES_RECONCILIATION_ICON_COLORS.primary}"/>`,
  `<path d="${SALES_RECONCILIATION_ICON_PATHS.check}" stroke="${SALES_RECONCILIATION_ICON_COLORS.paper}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>`,
  '</svg>'
].join('')
