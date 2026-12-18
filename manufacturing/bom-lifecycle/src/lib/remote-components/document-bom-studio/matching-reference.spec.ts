import { pbomRootNavigation, pbomReturnNavigation } from '../bom-lifecycle-flow/src/navigation'
import { pbomLocation, pbomLocationQuery, samePbomLocation } from '../bom-pbom-library/src/location'
import { candidateBlockers } from './matching-workspace-state'
import { createDocumentBomPreview } from '../../document-bom/preview'
import { text, studioLocationSchema } from '../../document-bom/contracts'
import { createPbomLibraryI18n } from '../bom-pbom-library/src/i18n'

it('renders the source version separately from the PBOM revision in both locales', () => {
  const zh = createPbomLibraryI18n('zh-Hans')
  const en = createPbomLibraryI18n('en-US')
  expect(zh.t('reference.version', { version: 'TEST-1', revision: 3 })).toBe('来源版本 TEST-1 · 修订 R3')
  expect(en.t('reference.version', { version: 'TEST-1', revision: 3 })).toBe('Source version TEST-1 · Revision R3')
  expect(zh.t('reference.count', { objects: 4, saved: 2 })).toBe('4 个对象 · 2 个已保存特征值')
  expect(en.t('reference.count', { objects: 4, saved: 2 })).toBe('4 objects · 2 saved feature values')
})

it('opens the exact PBOM revision with the feature tab in one navigation request', () => {
  expect(pbomRootNavigation(' auto-revision-3 ', 'features')).toEqual({
    commandKey: 'workbench.navigation.open',
    payload: { target: 'workbench.view', viewKey: 'bom_lifecycle_pbom_library', selectionId: 'auto-revision-3', parameters: { section: 'library', tab: 'features' } }
  })
  expect(pbomRootNavigation('auto-revision-2').payload).not.toHaveProperty('parameters')
  expect(() => pbomRootNavigation(' ')).toThrow('pbom_root_id_required')
})
it('retains the originating case, product and candidate across PBOM tabs and reloads', () => {
  const target = { viewKey: 'bom_lifecycle_contract_bom_studio', caseId: 'AUTO-CASE-001', productLineId: 'auto-product-1', candidateId: 'auto-revision-3' }
  const request = pbomRootNavigation('auto-revision-3', 'features', target)
  const first = pbomLocation(request.payload)
  const reloaded = pbomLocation(pbomLocationQuery({ ...first, tab: 'source' }))
  expect(reloaded.returnTo).toEqual(target)
  expect(pbomReturnNavigation(reloaded.returnTo!).payload).toEqual({ target: 'workbench.view', viewKey: target.viewKey, selectionId: target.caseId, parameters: { productLineId: target.productLineId, tab: 'matching', matchingCandidateId: target.candidateId } })
  const back = pbomReturnNavigation(reloaded.returnTo!).payload
  expect(studioLocationSchema.parse({ caseId: back.selectionId, ...back.parameters }).matchingCandidateId).toBe(target.candidateId)
  expect(studioLocationSchema.safeParse({ caseId: target.caseId, adminOverride: true }).success).toBe(false)
  expect(samePbomLocation(first, { ...first, returnTo: { ...target, caseId: 'AUTO-CASE-002' } })).toBe(false)
  expect(pbomLocation({ ...request.payload, parameters: { ...(request.payload.parameters as object), returnViewKey: 'unrelated_admin_view' } }).returnTo).toBeUndefined()
})
it('separates key adoption blockers from optional reference gaps', () => {
  const product = createDocumentBomPreview('contract').products[0]
  const base = { featureKey: 'drive', featureName: '驱动方式', order: 1, weight: 1, caseValue: 'AWD', referenceValue: 'FWD', caseUnit: null, referenceUnit: null, sequenceMatched: false, cumulativeScore: 0 }
  const candidate = { id: 'auto-revision-3', code: 'AUTO-MOTOR-001', version: 'TEST-1', score: 80, eligible: false, selected: false, reason: text('required_feature_mismatch','required_feature_mismatch'), comparisons: [
    { ...base, required: true, status: 'value_mismatch' as const },
    { ...base, featureKey: 'sensor', required: false, status: 'reference_missing' as const },
    { ...base, featureKey: 'platform', required: true, status: 'matched' as const }
  ] }
  expect(candidateBlockers(candidate, product).map(row => row.featureKey)).toEqual(['drive'])
})
