import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const REMOTE_ROOT = join(__dirname, '..')

function readBundleCss(entryKey: string) {
  return readFileSync(join(REMOTE_ROOT, entryKey, 'app.css'), 'utf8')
}

function compact(css: string) {
  return css.replace(/\s+/g, '')
}

function mediaBlocks(css: string, query: string) {
  const blocks: string[] = []
  let index = 0
  while ((index = css.indexOf(query, index)) !== -1) {
    const start = css.indexOf('{', index)
    if (start === -1) break
    let depth = 0
    for (let cursor = start; cursor < css.length; cursor += 1) {
      if (css[cursor] === '{') depth += 1
      else if (css[cursor] === '}') {
        depth -= 1
        if (depth === 0) {
          blocks.push(css.slice(index, cursor + 1))
          index = cursor + 1
          break
        }
      }
    }
  }
  return blocks.join('\n')
}

describe('Shift-left compiled CSS layout contract across remote components', () => {
  it.each([
    'bom-contract-bom-studio',
    'bom-sales-order-bom-studio',
    'bom-contract-workbench',
    'bom-production-workbench'
  ])('%s defines responsive desktop split-pane and narrow-screen surface switching', (entryKey) => {
    const css = compact(readBundleCss(entryKey))
    const desktopMedia = mediaBlocks(css, '@media(min-width:48rem)')
    const mobileMedia = mediaBlocks(css, '@media(max-width:47.99rem)')

    expect(css).toMatch(/\.fulfillment-resizable-split\.items-stretch\{[^}]*flex:1[^}]*min-height:0/)
    expect(desktopMedia).toContain('.fulfillment-resizable-split')
    expect(desktopMedia).toContain('var(--fulfillment-editor-width')
    expect(desktopMedia).toMatch(/\.studio-mobile-switch\{[^}]*display:none/)
    expect(desktopMedia).toMatch(/\.fulfillment-split-handle\{[^}]*display:flex/)

    // Desktop display:flex override must appear after base Tailwind .hidden{display:none}
    const baseHiddenIdx = css.indexOf('.hidden{display:none}')
    const handleFlexIdx = css.indexOf('.fulfillment-split-handle{display:flex}')
    expect(handleFlexIdx).toBeGreaterThan(-1)
    if (baseHiddenIdx > -1) {
      expect(handleFlexIdx).toBeGreaterThan(baseHiddenIdx)
    }

    expect(mobileMedia).toMatch(/\[data-mobile-surface=["']?editor["']?\]/)
    expect(mobileMedia).toContain('.studio-preview')
    expect(mobileMedia).toMatch(/\[data-mobile-surface=["']?preview["']?\]/)
    expect(mobileMedia).toContain('.studio-editor')
  })

  it('bom-lifecycle-document-center retains 3-pane scroll, toolbar, folder tree, and collapsed rail styles', () => {
    const css = compact(readBundleCss('bom-lifecycle-document-center'))
    expect(css).toMatch(/\.document-pane\{[^}]*min-width:0[^}]*min-height:0/)
    expect(css).toMatch(/\.document-scroll\{[^}]*overflow:auto/)
    expect(css).toMatch(/\.panel-toolbar\{[^}]*display:flex/)
    expect(css).toMatch(/\.panel-toolbar-title\{[^}]*font-weight:600/)
    expect(css).toMatch(/\.folder-tree-item\.is-active\{[^}]*background:var\(--foreground\)/)
    expect(css).toMatch(/\.collapsed-panel-rail\{[^}]*flex-direction:column/)
    expect(css).toMatch(/\.collapsed-panel-label\{[^}]*writing-mode:vertical-rl/)
  })

  it('bom-lifecycle-knowledge-governance retains 3-card bottom grid layout', () => {
    const css = compact(readBundleCss('bom-lifecycle-knowledge-governance'))
    const rule = css.match(/\.governance-bottom-grid\{([^}]*)\}/)?.[1] ?? ''
    expect(rule).toContain('display:grid')
    expect(rule).toContain('gap:')
    expect(mediaBlocks(css, '@media(min-width:64rem)')).toMatch(/\.governance-bottom-grid\{[^}]*repeat\(3,/)
  })

  it('bom-super-bom retains full-height shell and family/version cascader styles', () => {
    const css = compact(readBundleCss('bom-super-bom'))
    expect(css).toMatch(/\.super-bom-app\{[^}]*display:flex[^}]*flex-direction:column/)
    expect(css).toMatch(/\.bom-cascader\{[^}]*width:/)
    expect(css).toMatch(/\.bom-version-option\{[^}]*display:flex/)
  })

  it('document-bom-studio change tree retains selected row highlight', () => {
    const css = compact(readBundleCss('bom-contract-bom-studio'))
    expect(css).toMatch(/\.change-tree-row\.change-tree-selected\{[^}]*background:var\(--accent\)/)
  })

  it('bom-lifecycle-flow stacks node-card-body vertically and sizes agent-execution-dot visibly', () => {
    const css = compact(readBundleCss('bom-lifecycle-flow'))
    expect(css).not.toMatch(/\.node-card-body[^{]*\{display:flex;align-items:center/)
    expect(css).toMatch(/\.node-card-body\{[^}]*display:grid/)
    expect(css).toMatch(/\.agent-execution-dot\{[^}]*width:8px[^}]*height:8px/)
  })
})
