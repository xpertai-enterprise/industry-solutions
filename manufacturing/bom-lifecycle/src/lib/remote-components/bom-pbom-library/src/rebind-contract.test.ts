import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createPbomLibraryI18n, normalizePbomLibraryLocale } from './i18n'

describe('PBOM Super BOM version rebind Remote View contract', () => {
  const source = readFileSync(join(__dirname, 'main.tsx'), 'utf8')

  it('uses the shared shadcn selection and dialog primitives with provider-backed preview and commit actions', () => {
    expect(source).toContain('<RebindDialog')
    expect(source).toContain("remoteBridge.executeAction('preview_pbom_super_bom_rebind'")
    expect(source).toContain("remoteBridge.executeAction('rebind_pbom_super_bom_version'")
    expect(source).toContain('data-testid="change-super-bom-version"')
    expect(source).toContain('<Select value={value} onValueChange={onValueChange}')
    expect(source).not.toContain('window.confirm')
  })

  it('normalizes host locales and resolves localized rebind copy through the view facade', () => {
    expect(normalizePbomLibraryLocale('zh_CN')).toBe('zh-Hans')
    expect(normalizePbomLibraryLocale('en_GB')).toBe('en-US')
    expect(createPbomLibraryI18n('zh-Hans').t('rebind.action')).toBe('更改关联')
    expect(createPbomLibraryI18n('zh-Hans').t('layout.resizePanels')).toBe('调整 PBOM 导航与详情面板宽度')
    expect(createPbomLibraryI18n('en-US').t('rebind.createRevision', { revision: 4 })).toBe('A new PBOM revision R4 will be created.')
  })
})
