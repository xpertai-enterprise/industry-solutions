import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  createRemoteI18n,
  defineRemoteMessages,
  normalizeRemoteLocale,
  pickLocalizedText,
  toPlatformLocaleKey
} from './i18n'
import { REGISTRY_MESSAGES } from './drawing-material/src/registry-i18n'

const TEST_MESSAGES = defineRemoteMessages({
  'en-US': { greeting: 'Hello {name}', itemCount: '{count} items' },
  'zh-Hans': { greeting: '你好，{name}', itemCount: '{count} 项' }
})

describe('remote component i18n', () => {
  it.each([
    [undefined, 'en-US'],
    ['en', 'en-US'],
    ['en_GB', 'en-US'],
    ['zh', 'zh-Hans'],
    ['zh_CN', 'zh-Hans'],
    ['zh-Hans-SG', 'zh-Hans'],
    ['zh-Hant', 'en-US'],
    ['zh_TW', 'en-US'],
    ['fr-FR', 'en-US']
  ])('normalizes %s with an explicit fallback', (input, expected) => {
    expect(normalizeRemoteLocale(input)).toBe(expected)
  })

  it('translates typed keys and interpolates parameters', () => {
    const english = createRemoteI18n(TEST_MESSAGES, 'en-US')
    const chinese = createRemoteI18n(TEST_MESSAGES, 'zh-Hans')
    expect(english.t('greeting', { name: 'Ada' })).toBe('Hello Ada')
    expect(chinese.t('itemCount', { count: 3 })).toBe('3 项')
  })

  it('adapts platform localized objects without leaking platform keys into views', () => {
    const message = { en_US: 'Operation failed', zh_Hans: '操作失败' }
    expect(toPlatformLocaleKey('zh-Hans')).toBe('zh_Hans')
    expect(pickLocalizedText(message, 'zh-Hans')).toBe('操作失败')
    expect(pickLocalizedText({ en_US: 'Fallback' }, 'zh-Hans')).toBe('Fallback')
  })

  it('keeps the extracted registry catalogs structurally complete', () => {
    expect(flattenKeys(REGISTRY_MESSAGES['zh-Hans'])).toEqual(flattenKeys(REGISTRY_MESSAGES['en-US']))
  })

  it('does not allow locale-driven UI copy branches in component source', () => {
    const violations = sourceFiles(__dirname)
      .filter((file) => !file.endsWith('.spec.ts') && !file.endsWith('.spec.tsx'))
      .flatMap((file) => {
        const source = readFileSync(file, 'utf8')
        const patterns = [
          /\b(?:locale|currentLocale)\s*===\s*['"](?:zh-Hans|en-US)['"]/g,
          /\b(?:props|runtime)\.locale\s*===\s*['"](?:zh-Hans|en-US)['"]/g,
          /\b(?:zh|isChinese)\s*\?\s*['"`]/g,
          /\.startsWith\(\s*['"]zh['"]\s*\)/g
        ]
        return patterns.flatMap((pattern) => [...source.matchAll(pattern)].map((match) => `${file}:${lineNumber(source, match.index ?? 0)}`))
      })
    expect(violations).toEqual([])
  })
})

function flattenKeys(value: object, prefix = ''): string[] {
  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key
    return child && typeof child === 'object' ? flattenKeys(child, path) : [path]
  }).sort()
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.(?:ts|tsx)$/.test(entry.name) ? [path] : []
  })
}

function lineNumber(source: string, index: number): number {
  return source.slice(0, index).split('\n').length
}
