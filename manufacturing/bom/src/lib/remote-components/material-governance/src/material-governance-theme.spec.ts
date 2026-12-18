import { readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('Material governance Remote View theme contract', () => {
  const source = readFileSync(join(__dirname, 'main.tsx'), 'utf8')
  const styles = readFileSync(join(__dirname, '..', 'component.css'), 'utf8')

  it('uses host tokens and installs the compact shadcn theme', () => {
    expect(source).toContain("from '@xpert-ai/shadcn-ui'")
    expect(source).toContain("installShadcnThemeVars({ density: 'compact' })")
    expect(source).toContain("colorPrimary: '--xui-color-primary'")
    expect(source).toContain("colorBackground: '--xui-color-background'")
    expect(source).toContain('XpertRemoteUI')
  })

  it('uses shadcn primitives instead of native action and table markup', () => {
    expect(source).toContain('<Button')
    expect(source).toContain('<Card')
    expect(source).toContain('<Table')
    expect(source).not.toMatch(/<button\b/)
    expect(source).not.toMatch(/<table\b/)
  })

  it('does not introduce component-owned colors, gradients, or shadows', () => {
    const maintainedUi = `${source}\n${styles}`
    expect(maintainedUi).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(maintainedUi).not.toMatch(/rgba?\s*\(/i)
    expect(maintainedUi).not.toMatch(/(?:linear|radial)-gradient\s*\(/i)
    expect(styles).not.toMatch(/box-shadow\s*:/i)
  })

  it('keeps the layout compact and semantic', () => {
    expect(source).toContain('min-h-screen bg-background p-3 text-foreground')
    expect(source).toContain('<Table variant="sm">')
    expect(source).toContain('<Button size="xs"')
    expect(source).toContain('text-muted-foreground')
    expect(source).toContain('xl:grid-cols-5')
    expect(source).toContain('Canonical Material 三视图')
  })
})
