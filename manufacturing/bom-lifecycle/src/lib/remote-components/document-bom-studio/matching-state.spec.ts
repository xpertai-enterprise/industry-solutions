import { createDocumentBomPreview } from '../../document-bom/preview'
import { text } from '../../document-bom/contracts'
import { candidateReasonKey, matchingMessageKey } from './matching-state'
import { studioI18n } from './i18n'

it('distinguishes unconfirmed features, an unstarted match and an empty reference library', () => {
  const product = createDocumentBomPreview('contract').products[0]
  product.candidates = []; product.pbomSelectionId = null; product.featureSnapshotId = null
  expect(matchingMessageKey(product)).toBe('confirmFeaturesBeforeMatch')
  product.featureSnapshotId = 'features'
  expect(matchingMessageKey(product)).toBe('matchNotStarted')
  product.pbomSelectionId = 'match'
  expect(matchingMessageKey(product)).toBe('noReferenceBoms')
  expect(studioI18n('zh-Hans').t(matchingMessageKey(product)!)).not.toContain('特征缺失')
  product.blockers = [text('specified_bom_has_no_eligible_revision', 'specified_bom_has_no_eligible_revision')]
  expect(matchingMessageKey(product)).toBe('specifiedReferenceNotFound')
})

it('shows actual rejected candidates instead of asking to fill in Case features', () => {
  const product = createDocumentBomPreview('contract').products[0]
  product.candidates = [{ id: 'reference', code: 'AUTO-MOTOR-001', version: 'TEST-1', eligible: false, selected: false,
    score: 50, reason: text('required_feature_mismatch', 'required_feature_mismatch') }]
  expect(matchingMessageKey(product)).toBe('historicalMatchExplanation')
  product.candidates[0].selected = true
  expect(matchingMessageKey(product)).toBe('partialReferenceSelected')
  expect(studioI18n('zh-Hans').t(candidateReasonKey('unit_mismatch')!)).toContain('单位')
  expect(candidateReasonKey('unknown_reason')).toBeUndefined()
})
