/// <reference types="jest" />

import { createI18n } from './i18n'

describe('BOM lifecycle remote view i18n', () => {
  it('interpolates the technical-notice evidence count in both locales', () => {
    expect(createI18n('zh-Hans').t('notice.composite.evidenceCount', { count: 3 })).toBe('3 条证据')
    expect(createI18n('en-US').t('notice.composite.evidenceCount', { count: 3 })).toBe('3 evidence item(s)')
  })
})
