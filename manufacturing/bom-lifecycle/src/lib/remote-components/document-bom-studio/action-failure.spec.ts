import { documentFeatureContractSchema } from '../../document-bom/runtime/ui-contracts'
import { checkResponse, describeActionFailure, StudioActionFailure } from './action-failure'
import { studioI18n } from './i18n'

const product = { featureContract: [documentFeatureContractSchema.parse({ revision: 1, categoryKey: 'motor', requirementCategoryCode: 'motor', purposes: ['display'], key: 'bearing_brand', definitionRef: 'bearing_brand', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', name: '汽车电机轴承品牌', valueType: 'multi_enum', unit: '' })] }
it('retains structured failure code and feature targets across the View bridge', () => {
  expect(() => checkResponse({ success: false, message: 'bearing_brand', data: { errorCode: 'source_conflict_unresolved', targets: ['bearing_brand'] } })).toThrow(StudioActionFailure)
  expect(() => checkResponse({ success: true, data: { receipt: {} } })).not.toThrow()
})
it('explains both structured and legacy field-only conflict errors with a valid correction target', () => {
  for (const targets of [[], ['bearing_brand', 'unknown', 'bearing_brand']]) {
    const result = describeActionFailure(new StudioActionFailure('bearing_brand', 'source_conflict_unresolved', targets), product, studioI18n('zh-Hans'))
    expect(result).toEqual({ featureKeys: ['bearing_brand'], message: expect.stringContaining('汽车电机轴承品牌') })
    expect(result.message).toContain('保存后再确认特征')
    expect(result.message).not.toContain('bearing_brand')
  }
})
it('does not invent a feature target for unrelated failures', () => {
  expect(describeActionFailure(new Error('连接失败，请重试'), product, studioI18n('zh-Hans'))).toEqual({ featureKeys: [], message: '连接失败，请重试' })
})
it('explains an existing unit rejection using the current feature definition and keeps unrelated failures intact', () => {
  const voltage = { featureContract: [{ ...product.featureContract[0], key: 'rated_voltage', name: '额定电压', unit: 'V' }] }
  const reason = new StudioActionFailure('feature_unit_mismatch:rated_voltage:V', 'feature_validation_failed')
  const result = describeActionFailure(reason, voltage, studioI18n('zh-CN'))
  expect(result.featureKeys).toEqual(['rated_voltage'])
  expect(result.message).toMatch(/额定电压.*V.*手动填写/)
  expect(result.message).not.toContain('feature_unit_mismatch')
  expect(describeActionFailure(reason, product, studioI18n('zh-CN')).message).toBe(reason.message)
})
