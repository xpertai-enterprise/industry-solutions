import { checkedCatalogAction, formFromDeclaration, toLocalDateTime, validateCatalogForm } from './catalog-form'
import { catalogText } from './i18n'
const declaration = { namespace: 'automotive-test', title: 'Automotive catalog', plants: ['AUTO-PLANT'], materialClasses: ['bearing'], exportedAt: '2026-01-01T00:00:00.000Z', validUntil: '2099-01-01T00:00:00.000Z', expectedCount: 1, complete: true }
const now = Date.parse('2026-09-19T11:28:00.000Z')
describe('catalog form validation and action errors', () => {
  it('translates localized provider error codes instead of dropping them', () => {
    for (const locale of ['zh-Hans', 'en-US'] as const) {
      expect(() => checkedCatalogAction({ success: false, message: { zh_Hans: 'catalog_exported_in_future', en_US: 'catalog_exported_in_future' } }, locale)).toThrow(catalogText(locale, 'catalog_exported_in_future'))
    }
    expect(() => checkedCatalogAction({ success: false, message: { zh_Hans: 'Chinese detail', en_US: 'English detail' } }, 'en-US')).toThrow('English detail')
    expect(() => checkedCatalogAction({ success: false, message: 'catalog_revision_stale' }, 'zh-Hans')).toThrow(catalogText('zh-Hans', 'catalog_revision_stale'))
    expect(() => checkedCatalogAction({ success: false }, 'zh-Hans')).toThrow(catalogText('zh-Hans', 'failed'))
    expect(checkedCatalogAction({ success: true, data: { count: 1 } }, 'en-US')).toEqual({ count: 1 })
  })
  it('round trips local time and reports future export on its own field', () => {
    const form = formFromDeclaration(declaration)
    expect(validateCatalogForm(form, now)).toEqual({ errors: {}, declaration })
    form.exportedAt = toLocalDateTime('2026-09-19T11:30:00.000Z')
    expect(validateCatalogForm(form, now).errors).toEqual({ exportedAt: 'catalog_exported_in_future' })
    expect(validateCatalogForm(form, now + 120000).errors).toEqual({})
  })
  it('reports expiry, date order, missing values, duplicates and count bounds before submission', () => {
    const form = formFromDeclaration(declaration)
    expect(validateCatalogForm({ ...form, validUntil: toLocalDateTime(new Date(now).toISOString()) }, now).errors.validUntil).toBe('catalog_expired')
    expect(validateCatalogForm({ ...form, exportedAt: toLocalDateTime('2099-01-02T00:00:00Z') }, now).errors.validUntil).toBe('catalog_validity_invalid')
    for (const field of ['title', 'namespace', 'plants', 'materialClasses', 'exportedAt', 'validUntil', 'expectedCount'] as const) expect(validateCatalogForm({ ...form, [field]: '' }, now).errors[field]).toBeDefined()
    expect(validateCatalogForm({ ...form, plants: 'AUTO-PLANT, AUTO-PLANT' }, now).errors.plants).toBe('catalog_scope_duplicate')
    for (const count of ['0', '1.5', '100001']) expect(validateCatalogForm({ ...form, expectedCount: count }, now).errors.expectedCount).toBeDefined()
  })
})
