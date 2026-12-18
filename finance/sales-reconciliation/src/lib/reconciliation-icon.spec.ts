import {
  SALES_RECONCILIATION_ICON,
  SALES_RECONCILIATION_ICON_COLORS,
  SALES_RECONCILIATION_ICON_PATHS
} from './reconciliation-icon'

describe('sales reconciliation identity icon', () => {
  it('is a self-contained, theme-independent SVG optimized for small host surfaces', () => {
    expect(SALES_RECONCILIATION_ICON).toContain('viewBox="0 0 256 256"')
    expect(SALES_RECONCILIATION_ICON).toContain(SALES_RECONCILIATION_ICON_PATHS.paper)
    expect(SALES_RECONCILIATION_ICON).toContain(SALES_RECONCILIATION_ICON_PATHS.check)
    expect(SALES_RECONCILIATION_ICON).toContain(SALES_RECONCILIATION_ICON_COLORS.tile)
    expect(SALES_RECONCILIATION_ICON).toContain(SALES_RECONCILIATION_ICON_COLORS.primary)
    expect(SALES_RECONCILIATION_ICON).not.toContain('currentColor')
    expect(SALES_RECONCILIATION_ICON).not.toMatch(
      /<script|foreignObject|(?:href|src)=["']https?:|\son\w+=/i
    )
  })
})
