import { createDocumentBomPreview } from '../../document-bom/preview'
import { featureGroupProgress } from './feature-group-progress'
import { studioI18n } from './i18n'

it('counts definitions, not tool submissions, and does not call missing optional values extracted', () => {
  const product = createDocumentBomPreview('contract').products[0]
  const group = product.featureGroups[0]
  product.features = [product.features[0], { ...product.features[0] }]
  expect(featureGroupProgress(group, product)).toEqual({ covered: 1, total: 2, pending: 1, blocking: 1 })
  group.fields[1].required = false
  expect(featureGroupProgress(group, product)).toEqual({ covered: 1, total: 2, pending: 0, blocking: 0 })
})

it('keeps zero and false as extracted values, and includes review and engineering issues in pending counts', () => {
  const product = createDocumentBomPreview('technical_notice').products[0]
  product.features[0].value = '0'; product.features[1].value = 'false'
  product.features[1].status = 'review'
  product.featureGroups[0].fields[0].issues = ['feature_option_invalid']
  expect(featureGroupProgress(product.featureGroups[0], product)).toEqual({ covered: 2, total: 2, pending: 2, blocking: 1 })
})

it('uses the same grouped contract for every entry and translates progress with named parameters', () => {
  const groups = ['contract', 'sales_order', 'technical_notice'].map((kind) => createDocumentBomPreview(kind as 'contract' | 'sales_order' | 'technical_notice').products[0].featureGroups)
  expect(groups[1]).toEqual(groups[0]); expect(groups[2]).toEqual(groups[0])
  expect(studioI18n('zh-Hans').t('featureGroupCoverage', { covered: 1, total: 3 })).toBe('已覆盖 1 / 3')
  expect(studioI18n('en-US').t('featureGroupPending', { count: 2 })).toBe('2 to review')
})
