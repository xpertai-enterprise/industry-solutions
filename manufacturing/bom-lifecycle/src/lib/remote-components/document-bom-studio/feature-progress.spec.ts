import { createDocumentBomPreview } from '../../document-bom/preview'
import { featureTaskForStep, featureProgress, featureState, featureNextStep, featureStepLabels, featureStepHints } from './feature-progress'
import { studioI18n } from './i18n'
import { activeRequirementGaps } from './feature-evolution-state'
import { studioRuntimeSchema } from '../../document-bom/runtime/ui-contracts'
import { featureGapSchema } from '../../document-bom/evolution/contracts'

it('partitions unique features and never counts duplicate observations as extra work', () => {
  const product = createDocumentBomPreview('contract').products[0]
  const base = product.featureGroups[0].fields[0], observation = product.features[0]
  product.featureGroups = [{ ...product.featureGroups[0], fields: [
    { ...base, key: 'required', required: true, issues: [] },
    { ...base, key: 'review', issues: [], required: false },
    { ...base, key: 'optional', issues: [], required: false },
    { ...base, key: 'confirmed', issues: [], required: true }
  ] }]
  product.features = [{ ...observation, key: 'review', value: 'false', status: 'review' }, { ...observation, key: 'review', value: 'false', status: 'review' }, { ...observation, key: 'confirmed', value: '0', status: 'confirmed' }]
  expect(featureProgress(product)).toEqual({ total: 4, processed: 2, ready: 1, unprocessed: 2, blocking: 0, review: 1, optional: 0, confirmed: 1 })
  expect(featureProgress(product, [], [{ featureKey: 'required', status: 'not_found', reason: 'Searched assigned sources' }, { featureKey: 'optional', status: 'not_found', reason: 'Searched assigned sources' }])).toMatchObject({ processed: 4, ready: 2, blocking: 1, optional: 1, unprocessed: 0 })
  product.featureGroups[0].fields[3].issues = ['feature_conflict']
  expect(featureState(product.featureGroups[0].fields[3], product)).toBe('blocking')
})

it('keeps enum warnings reviewable and shows check before confirm, then matching', () => {
  const product = createDocumentBomPreview('contract').products[0]
  product.featureGroups.forEach(g => g.fields.forEach(f => { f.required = false; f.issues = []; f.warnings = ['feature_option_unlisted'] }))
  const progress = featureProgress(product)
  const runtime = studioRuntimeSchema.shape.products.element.parse({ id: product.id, revision: 1, phase: 'features_draft', input: { lineNo: '1', name: 'Automotive motor', model: 'AUTO-M', orderQuantity: 1, unit: 'EA', sourceReferences: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'C1', quote: 'Automotive motor' }] }, artifacts: { context: 'context' }, observations: [], changeIntents: [], extractionComplete: false, featureContract: [], materialRequests: [] })
  expect(progress.blocking).toBe(0)
  expect(featureNextStep(runtime, progress, undefined)).toBe('check')
  runtime.extractionComplete = true
  expect(featureNextStep(runtime, progress, undefined)).toBe('confirm')
  const scan = { productLineId: runtime.id, total: 2, reviewed: 1, missingChunkIds: ['appendix'], unavailableSourceIds: [] }
  expect(featureNextStep(runtime, progress, scan)).toBe('scan')
  expect(featureNextStep(runtime, progress, { ...scan, unavailableSourceIds: ['source-001'] })).toBe('sources')
  expect(featureNextStep(runtime, progress, { ...scan, reviewed: 2, missingChunkIds: [] })).toBe('confirm')
  runtime.artifacts.features = 'confirmed-snapshot'
  expect(featureNextStep(runtime, progress)).toBe('matching')
})

describe('next action for analyzed fields and remaining source requirements', () => {
  const runtime = studioRuntimeSchema.shape.products.element.parse({
    id: 'auto-product', revision: 1, phase: 'features_draft',
    input: { lineNo: '1', name: 'Automotive motor', model: 'AUTO-M', orderQuantity: 1, unit: 'EA', sourceReferences: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'C1', quote: 'Automotive motor' }] },
    artifacts: { context: 'context' }, observations: [], changeIntents: [], extractionComplete: false, featureContract: [], materialRequests: []
  })
  const progress = { total: 66, processed: 66, ready: 44, unprocessed: 0, blocking: 0, review: 22, optional: 44, confirmed: 0 }
  const pendingScan = { productLineId: runtime.id, total: 1, reviewed: 0, missingChunkIds: ['C1'], unavailableSourceIds: [] }
  const completeScan = { ...pendingScan, reviewed: 1, missingChunkIds: [] }

  it('continues the 0/1 source scan despite 22 reviewable fields', () => {
    const step = featureNextStep(runtime, progress, pendingScan)
    expect(step).toBe('scan')
    expect(featureTaskForStep(step)).toBe('bom-scan-source-requirements')
    expect(featureTaskForStep('extract')).toBe('bom-analyze-product-requirements')
    expect(featureTaskForStep('confirm')).toBeUndefined()
    expect(featureStepLabels[step]).toBe('progressScan')
    expect(featureStepHints[step]).toBe('progressScanHint')
  })

  it('requires source recovery before review when an assigned source is unavailable', () => {
    expect(featureNextStep(runtime, progress, { ...completeScan, unavailableSourceIds: ['source-001'] })).toBe('sources')
  })

  it('handles actual blockers before review and does not restart extraction for reviewable results', () => {
    expect(featureNextStep(runtime, { ...progress, blocking: 1, review: 21 }, completeScan)).toBe('resolve')
    expect(featureNextStep(runtime, { ...progress, unprocessed: 1, processed: 65, review: 21 }, completeScan)).toBe('extract')
  })

  it('offers persisted confirmation regardless of the displayed feature subtab or filter', () => {
    expect(featureNextStep(runtime, progress, completeScan)).toBe('check')
    const checked = { ...runtime, extractionComplete: true }
    const current = { ...progress, total: 67, processed: 67, ready: 46, review: 21, optional: 45, confirmed: 1 }
    expect(featureNextStep(checked, current, completeScan)).toBe('confirm')
    expect(featureNextStep(checked, { ...current, ready: 67, review: 0, confirmed: 22 }, completeScan)).toBe('confirm')
    expect(studioI18n('zh-Hans').t(featureStepLabels.confirm)).toBe('确认提取结果并进入 BOM 匹配')
    expect(runtime.artifacts.features).toBeUndefined()
  })

  it('continues to matching after explicit confirmation even when historical observations remain reviewable', () => {
    expect(featureNextStep({ ...runtime, artifacts: { ...runtime.artifacts, features: 'confirmed-snapshot' } }, progress, completeScan)).toBe('matching')
  })
})

it('offers extraction before manual resolution when no value has ever been extracted', () => {
  const product = createDocumentBomPreview('contract').products[0]
  product.featureGroups.forEach(g => g.fields.forEach(f => { f.required = true; f.issues = ['required_feature_missing']; f.warnings = [] }))
  product.features = []
  const runtime = studioRuntimeSchema.shape.products.element.parse({ id: product.id, revision: 1, phase: 'features_draft', input: { lineNo: '1', name: 'Automotive motor', model: 'AUTO-M', orderQuantity: 1, unit: 'EA', sourceReferences: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'C1', quote: 'Automotive motor' }] }, artifacts: { context: 'context' }, observations: [], changeIntents: [], extractionComplete: false, featureContract: [], materialRequests: [] })
  expect(featureProgress(product).unprocessed).toBeGreaterThan(0)
  expect(featureNextStep(runtime, featureProgress(product))).toBe('extract')
  const observation = createDocumentBomPreview('contract').products[0].features[0]
  product.features = [{ ...observation, key: product.featureGroups[0].fields[0].key, value: '400', status: 'confirmed' }]
  product.featureGroups.forEach(g => g.fields.forEach(f => { f.issues = [] }))
  expect(featureNextStep(runtime, featureProgress(product))).toBe('extract')
  const reports = product.featureGroups.flatMap(g => g.fields).map(f => ({ featureKey: f.key, status: 'not_found' as const, reason: 'Searched automotive sources' }))
  expect(featureNextStep(runtime, featureProgress(product, [], reports))).toBe('resolve')
})

it('excludes optional absences, duplicate tasks and adopted history from engineering attention', () => {
  const input = featureGapSchema.parse({ label: 'Automotive cooling', featureKey: 'cooling', value: 'liquid', category: 'new_feature', engineeringImpact: true, explanation: 'Explicit cooling requirement', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'C1', quote: 'liquid cooling' }] })
  const base = { id: 'active', productLineId: 'P1', input, status: 'open', requestId: null, taskError: null, taskStatus: null, resolutionReason: null }
  const evolution = { requests: [], adoptions: [], gaps: [base, { ...base, id: 'optional', optionalAbsence: true }, { ...base, id: 'duplicate', supersededById: 'active' }, { ...base, id: 'history', status: 'adopted' }] }
  expect(activeRequirementGaps(evolution, 'P1').map(g => g.id)).toEqual(['active'])
})


it('shows zero searched for 66 untouched optional fields even with a partially scanned source', () => {
  const product = createDocumentBomPreview('contract').products[0]
  const group = product.featureGroups[0]
  product.featureGroups = [{ ...group, fields: Array.from({ length: 66 }, (_, i) => ({ ...group.fields[0], key: `auto_feature_${i}`, required: false, issues: [] })) }]
  product.features = []
  const progress = featureProgress(product)
  expect(progress).toMatchObject({ total: 66, processed: 0, unprocessed: 66, optional: 0, ready: 0 })
  const runtime = { artifacts: { context: 'bound-context' }, extractionComplete: false }
  expect(featureNextStep(runtime as Parameters<typeof featureNextStep>[0], progress, { productLineId: product.id, total: 26, reviewed: 14, missingChunkIds: ['pending'], unavailableSourceIds: [] })).toBe('extract')
})
