jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { fieldSearchReports, unsearchedFeatureKeys } from './field-search-progress'
import { sourceCoverageScopeHash } from './source-coverage'
import { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from './document-bom.entities'

function fixture() {
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: 'auto-product', artifacts: { context: 'context' }, input: { lineNo: '1', name: '汽车电机', sourceReferences: [] } })
  const artifact = (id: string, kind: DocumentBomArtifactEntity['kind'], payload: DocumentBomArtifactEntity['payload'], revision = 1) => Object.assign(new DocumentBomArtifactEntity(), { id, kind, productLineId: product.id, revision, payload, createdAt: new Date(revision * 1000) })
  const group = artifact('group', 'evidence_group', { scopeHash: sourceCoverageScopeHash(product), features: [{ key: 'cooling' }] })
  const result = artifact('result', 'evidence_candidates', { groupId: group.id, results: [{ featureKey: 'cooling', status: 'no_result', reason: '未在本轮汽车资料检索中找到' }] }, 2)
  return { product, artifact, group, result }
}
it('separates current searched absence from legacy, stale, foreign and reset search receipts', () => {
  const f = fixture()
  expect(fieldSearchReports(f.product, [f.group, f.result])).toEqual([{ featureKey: 'cooling', status: 'not_found', reason: '未在本轮汽车资料检索中找到' }])
  expect(fieldSearchReports(f.product, [f.group, { ...f.result, productLineId: 'other' }])).toEqual([])
  expect(fieldSearchReports(f.product, [{ ...f.group, payload: { features: [{ key: 'cooling' }] } }, f.result])).toEqual([])
  expect(fieldSearchReports(f.product, [f.group, f.result, f.artifact('reset', 'feature_reset', {}, 3)])).toEqual([])
  f.product.input.lineNo = '2'
  expect(fieldSearchReports(f.product, [f.group, f.result])).toEqual([])
})
it('uses the newest current receipt and excludes fields outside the assigned group', () => {
  const f = fixture()
  const latest = f.artifact('latest', 'evidence_candidates', { groupId: f.group.id, results: [{ featureKey: 'cooling', status: 'failed' }, { featureKey: 'invented', status: 'no_result' }] }, 3)
  expect(fieldSearchReports(f.product, [f.group, f.result, latest])).toEqual([])
})

it('requires every assigned field to have a saved value, explicit search result or current manual decision', () => {
  const f = fixture()
  f.product.observations = [{ featureKey: 'power', value: 20, confidence: 1, evidence: [] }]
  const keys = ['power', 'cooling', 'insulation', 'bearing']
  expect(unsearchedFeatureKeys(keys, f.product, [f.group, f.result], new Set(['insulation']))).toEqual(['bearing'])
  const failed = f.artifact('failed', 'evidence_candidates', { groupId: f.group.id, results: [{ featureKey: 'cooling', status: 'failed' }] }, 3)
  expect(unsearchedFeatureKeys(keys, f.product, [f.group, f.result, failed], new Set(['insulation']))).toEqual(['cooling', 'bearing'])
})
